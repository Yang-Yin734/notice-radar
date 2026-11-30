import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

/**
 * 配置即接口：别人接入自己学校，理论上只改 YAML，不写代码。
 * 这里只对外暴露稳定的字段，内部实现随便改。
 */

const selectorsSchema = z.object({
  /** 每条通知的容器选择器，例如 `div.notice-item.clearfix` */
  item: z.string().min(1),
  /** 标题：`a` 取文本、`a@title` 取属性 */
  title: z.string().min(1),
  /** 链接：`a@href`；留空则用列表页地址 */
  link: z.string().optional(),
  /** 日期：`div.date-box-sm`；留空则 date=null */
  date: z.string().optional(),
  /**
   * 从**链接**里取日期的正则（三个捕获组：年、月、日），例如 `/2026/0930/` 这种地址：
   * `dateFromLink: '/(\\d{4})/(\\d{2})(\\d{2})/'`
   *
   * 为什么需要：博达（Boda）CMS 的站点把日期拆成"日 / 年月"两块显示（南开就是这样），
   * 页面上根本没有一个能直接解析的日期字符串，但链接里带着 `/2026/0930/`。
   * 只在 `date` 选择器没解析出东西时才用它 —— 页面上的日期优先。
   */
  dateFromLink: z.string().optional(),
  /** 分类标签 */
  tag: z.string().optional(),
  /**
   * 下一页链接的选择器（例如 `span.p_next a@href`），配了它且 pages > 1 时，
   * 按页内「下页」链接跟链抓取（博达 CMS 的 tzgg/294.htm 这类倒序静态分页），
   * 而不是拼 ?page=N —— 很多站点直接忽略 page 参数，等于白抓一遍第 1 页。
   * 没配时沿用 pageUrls 的 ?page= / {page} 方式。
   */
  nextPage: z.string().optional(),
});

const sourceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  url: z.string().min(1),
  /** 适配器名：`html-list` 通用；`uestc/jwc` 这类是学校专属 */
  adapter: z.string().default('html-list'),
  enabled: z.boolean().default(true),
  /** 站内相对链接的拼接前缀，默认取 url 的 origin */
  baseUrl: z.string().optional(),
  selectors: selectorsSchema.optional(),
  /** 适配器私有参数，透传给适配器 */
  params: z.unknown().optional(),
  /**
   * 这个源必须用真浏览器渲染才能拿到内容（站点部署了 JS 机器人挑战）。
   * 默认不启用：只有显式加 --allow-browser 才会跑，见 README「合规与边界」。
   */
  requiresBrowser: z.boolean().default(false),
  /** 用浏览器渲染时，页面里出现这个字符串就认为挑战已通过（默认「通知」） */
  browserExpect: z.string().optional(),
  /**
   * 用无头浏览器（默认 true）。置 false 会弹出可见窗口 ——
   * 只有被站点识别并拒绝无头浏览器时才需要，因此只适合本机低频运行。
   */
  browserHeadless: z.boolean().default(true),
  /** 命中任一关键词才推送（留空表示不过滤） */
  include: z.array(z.string()).default([]),
  /** 命中任一关键词就丢弃 */
  exclude: z.array(z.string()).default([]),
  /**
   * 抓几页（issue #7）。默认 1 页。
   * URL 里可写 `{page}` 占位符；没写就改写/追加 `page` 查询参数（教务处列表是 `?page=2` 这种）。
   * 页与页之间会保持 --delay 的间隔，不连续猛击学校站点。
   */
  pages: z.number().int().positive().max(20).default(1),
  /** 给未来的自己/贡献者留的备注 */
  note: z.string().optional(),
  /** 覆盖全局 alerts.silenceDays：这个源多久没动静就该怀疑（例如假期本来就不发） */
  silenceDays: z.number().int().positive().optional(),
  /**
   * 覆盖全局 alerts.failureStreak：这个源**连续**失败多少次才告警。
   * 对"境外 runner 抓不稳"的站点（学校 WAF 只放行国内 IP）值得调大。
   */
  failureStreak: z.number().int().positive().optional(),
  /**
   * 关掉这个源的"抓取失败告警"（默认 true）。
   * 适合已确认"站点只对国内 IP 友好、云端抓不稳"的源；日报里的静默提示仍会兜底。
   */
  alertOnFailure: z.boolean().default(true),
  /**
   * **只采集不通知**（默认 false）。
   *
   * 给"刚接入、还没让用户订阅"的学校用：条目照常进归档、仪表盘与按校数据文件，
   * 但**不进即时推送、不进每日日报、也不发抓取故障告警** —— 免得用户被一堆自己没订阅的学校吵到。
   *
   * 这就是「先只抓不推」档：全国名单里陆续接入的学校先都这么放着，确认抓稳了再摘掉这个开关。
   */
  collectOnly: z.boolean().default(false),
  /**
   * 源级分类（可选），如「教务」「研究生」「人事」「就业」「学工」「综合」。
   *
   * 和 `selectors.tag` 的区别：`tag` 取自列表页里站点自己给的标签（很多站点根本没有），
   * `category` 是你在配置里显式声明的，用来在推送标题前加前缀（`[教务] 关于退课…`）
   * 和在仪表盘里按分类归组。不写就是「未分类」。
   */
  category: z.string().optional(),
});

/**
 * 推送通道（**全部可选，默认一个都不开**）。项目不绑定任何第三方推送服务：
 * 想收通知就在自己的配置里写 webhook / email；只想本地看就留 stdout。
 *
 * 历史上支持过的第三方通道（Server酱/微信、WxPusher、企业微信）都已移除 ——
 * 写进来会被校验挡下，这是有意的：静默忽略会让人以为"配好了却收不到"。
 */
const notifySchema = z.object({
  type: z.enum(['webhook', 'stdout', 'email']),
  enabled: z.boolean().default(true),
  url: z.string().optional(),
  urlEnv: z.string().optional(),
});

/**
 * 默认「抢时间」关键词：命中就立刻推送。
 *
 * 为什么要有这一层：通知分两种——「退课/选课/缓补考/推免」这类错过就麻烦的，
 * 和「讲座/公示」这类晚一天看也没关系的。以前全都即时推，期中期末手机上很吵；
 * 现在命中这些词的立刻推，其余的进每天早上 8 点的日报。
 *
 * 想改直接在自己的 YAML 里写 push.urgent（整个列表替换），或把 digestRest 设成 false
 * 恢复「全都即时推」的老行为。
 */
export const DEFAULT_URGENT_KEYWORDS = [
  // 只放「错过就真麻烦」的：报名/办理类必须带时间词，否则会误伤
  // （实测教训：只写「公示」「报名」「毕业」会把"奖励名单公示""毕业生问卷调查"也判成急事）
  '考试', '缓考', '补考', '重考', '重修', '调课', '停课', '四六级', '成绩查询',
  '退课', '补选', '选课',
  '推免', '保研', '奖学金', '国奖', '助学金', '评优',
  '报名截止', '报名时间', '截止', '缴费', '选导师', '开题',
  '学籍', '答辩', '学位', '开学', '报到',
];

const pushSchema = z.object({
  /** 命中任一关键词（标题或标签）→ 立刻推送 */
  urgent: z.array(z.string().min(1)).default(DEFAULT_URGENT_KEYWORDS),
  /** 命中任一关键词 → 既不时推、也不进日报（彻底静音，比如纯宣传类栏目） */
  mute: z.array(z.string().min(1)).default([]),
  /** 其余通知交给日报。设 false = 恢复「所有新通知都即时推」的老行为 */
  digestRest: z.boolean().default(true),
  /** 日报里每个来源最多列几条 */
  digestMaxPerSource: z.number().int().positive().default(8),
  /** 日报里最多列几条（超出提示「另有 N 条」） */
  digestMaxItems: z.number().int().positive().default(40),
});

const alertsSchema = z.object({
  /** 源抓取失败、或抓到了却解析不出条目时，发一条告警（走 notify 里启用的通道） */
  failureNotify: z.boolean().default(true),
  /**
   * 同一个源**连续**失败多少次才告警（默认 3）。
   * 为什么必须连续：GitHub runner 抓国内站点本来就约每 3 次有 1 次整体不通，
   * 只看单次失败会把"网络天气"当成故障 —— 实测真的误报过（4 个源同时告警，下一轮就恢复正常）。
   */
  failureStreak: z.number().int().positive().default(3),
  /**
   * 「网络天气」的门槛：当**所有**源都以网络层错误一起失败（fetch failed / 超时 / DNS）时，
   * 说明是 runner 到国内站点整体不通 —— 这事用户处理不了，也不该反复打扰，
   * 所以只在远高于普通阈值时才提醒。默认 12（20 分钟一轮 ≈ 4 小时持续不通）。
   */
  weatherStreak: z.number().int().positive().default(12),
  /** 同一个源的告警最短间隔（小时）—— 别每 20 分钟吵一次 */
  throttleHours: z.number().positive().default(12),
  /** 某源连续这么多天没有新通知，就怀疑它挂了（只在日报顶部提示，不当急事推） */
  silenceDays: z.number().int().positive().default(14),
  /** 归档观察期不足这么多天时，不下「从未抓到过条目」的判断 */
  warmupDays: z.number().int().positive().default(3),
});

const configSchema = z.object({
  school: z.string().min(1),
  name: z.string().min(1),
  notify: z.array(notifySchema).default([]),
  push: pushSchema.default({}),
  alerts: alertsSchema.default({}),
  sources: z.array(sourceSchema).min(1),
});

export type SourceConfig = z.infer<typeof sourceSchema>;
export type NotifyConfig = z.infer<typeof notifySchema>;
export type PushConfig = z.infer<typeof pushSchema>;
export type AlertsConfig = z.infer<typeof alertsSchema>;
export type RadarConfig = z.infer<typeof configSchema>;

function checkUrl(value: string, where: string): void {
  try {
    const u = new URL(value);
    if (!/^https?:$/.test(u.protocol)) throw new Error('只支持 http/https');
  } catch (e) {
    throw new Error(`${where} 不是合法 URL：${value}（${(e as Error).message}）`);
  }
}

const DOC_HINT = 'docs/add-your-school.md';

/** --only=a,b：只抓指定源（issue #2，调试单个源时不用等其它源的间隔）。 */
export function selectSources(sources: SourceConfig[], only?: string | null): SourceConfig[] {
  if (!only) return sources;
  const wanted = new Set(
    only
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  return sources.filter((s) => wanted.has(s.id));
}

/**
 * 翻页 URL（issue #7）。
 * URL 里写了 `{page}` 就替换占位符；否则改写/追加 `page` 查询参数（教务处列表是 `?page=N` 这种）。
 */
export function pageUrls(url: string, pages = 1): string[] {
  const count = Math.max(1, Math.floor(pages));
  if (count === 1) return [url];
  return Array.from({ length: count }, (_, i) => {
    const page = String(i + 1);
    if (url.includes('{page}')) return url.replace(/\{page\}/g, page);
    try {
      const u = new URL(url);
      u.searchParams.set('page', page);
      return u.toString();
    } catch {
      return url;
    }
  });
}

function sourceAt(raw: unknown, index: number): { id?: string; name?: string; adapter?: string } | null {
  const sources = (raw as { sources?: unknown } | null)?.sources;
  if (!Array.isArray(sources)) return null;
  const item = sources[index];
  return item && typeof item === 'object' ? (item as { id?: string; name?: string; adapter?: string }) : null;
}

function hintFor(field: string, adapter?: string): string {
  if (field === 'selectors.item') return 'html-list 适配器必须写 item（每条通知的容器选择器），例如 div.notice-item.clearfix';
  if (field === 'selectors.title') return '要写 title（标题选择器），例如 a 取文本、a@title 取属性';
  if (field === 'selectors') return `adapter=${adapter ?? 'html-list'} 需要 selectors，至少要有 item 与 title`;
  if (field === 'url') return '要写完整的 http/https 地址';
  if (field === 'id') return '每个源要有唯一 id，例如 jwc-important';
  if (field === 'name') return '写给人看的名字，例如 教务处·重要公告';
  if (field === 'pages') return 'pages 是正整数（抓几页），默认 1';
  if (field === 'adapter') return '适配器名写错了？跑 `radr list` 看可用的有哪些';
  return '检查这一项的取值';
}

/** 把 zod 的报错翻译成人话：带上源名字、说清缺什么、给出文档（issue #3）。 */
function explainIssue(issue: z.ZodIssue, raw: unknown): string {
  const path = issue.path;
  if (path[0] === 'sources' && typeof path[1] === 'number') {
    const s = sourceAt(raw, path[1]);
    const who = s?.name ?? s?.id;
    const label = `第 ${path[1] + 1} 个源${who ? `（${who}）` : ''}`;
    const field = path.slice(2).join('.') || '（源本身）';
    return `  ✗ ${label}的 ${field} 有问题：${issue.message}\n    提示：${hintFor(field, s?.adapter)}，见 ${DOC_HINT}`;
  }
  if (path[0] === 'push' || path[0] === 'alerts' || path[0] === 'notify') {
    return `  ✗ ${path.join('.')}：${issue.message}\n    提示：见 README 的「推送分级与每日日报」与「抓取健康告警」两节`;
  }
  return `  ✗ ${path.join('.') || '(根)'}：${issue.message}`;
}

/**
 * 历史上内置过、后来移除的第三方推送通道。
 * 不能让它掉进 zod 的「枚举值不对」里 —— 用户会以为是自己写错了，其实是项目不再支持了。
 */
const REMOVED_NOTIFY_CHANNELS: Record<string, string> = {
  serverchan: 'Server酱（转发到微信）',
  wxpusher: 'WxPusher（转发到微信）',
  'wecom-bot': '企业微信群机器人',
  'wecom-app': '企业微信应用消息',
};

/** 命中已移除的通道时返回一段人话提示，否则返回 null。 */
function removedNotifyChannelHint(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const list = (raw as { notify?: unknown }).notify;
  if (!Array.isArray(list)) return null;
  for (const entry of list) {
    const type = entry && typeof entry === 'object' ? (entry as { type?: unknown }).type : undefined;
    if (typeof type !== 'string' || !(type in REMOVED_NOTIFY_CHANNELS)) continue;
    return (
      `${type}（${REMOVED_NOTIFY_CHANNELS[type]}）已在 v0.11.0 从项目里移除。\n` +
      '    为什么：不再内置任何第三方推送服务（要注册、要扫码、密钥还容易过期失效）。\n' +
      '    改法：把 notify 里这一项删掉（默认就不推送），或换成通用通道 webhook / email / stdout，见 README 的「推送通道」。'
    );
  }
  return null;
}

export function loadConfig(file: string): RadarConfig {
  if (!fs.existsSync(file)) {
    throw new Error(`配置文件不存在：${file}\n提示：可以从 config/schools/uestc.yaml 复制一份改。`);
  }
  const raw = parseYaml(fs.readFileSync(file, 'utf8'));
  const removed = removedNotifyChannelHint(raw);
  if (removed) throw new Error(`配置文件校验失败：${file}\n  ✗ notify：${removed}`);
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => explainIssue(i, raw));
    throw new Error(`配置文件校验失败：${file}\n${lines.join('\n')}`);
  }
  const cfg = parsed.data;
  for (const s of cfg.sources) {
    checkUrl(s.url, `sources[${s.id}].url`);
    if (s.baseUrl) checkUrl(s.baseUrl, `sources[${s.id}].baseUrl`);
    if (s.adapter === 'html-list' && !s.selectors) {
      throw new Error(
        `配置文件校验失败：${file}\n  ✗ 源「${s.name}」（${s.id}）用了 html-list 适配器，但没写 selectors\n` +
          `    提示：至少要有 item 与 title，见 ${DOC_HINT}`,
      );
    }
  }
  return cfg;
}

/**
 * 读 `config/schools` 下**所有**学校预设的源。
 *
 * 为什么需要：日报与健康检查只加载一个默认配置，而「只采集不通知」（`collectOnly`）
 * 是写在**各校自己的预设**里的。全国名单陆续接入多所学校后，如果只看默认配置，
 * 日报就会把用户根本没订阅的学校的通知一起发出去 —— 那正是这个功能要避免的事。
 *
 * 坏掉的预设不阻塞日报（跳过并继续），因为它可能正在被人编辑。
 */
/**
 * 把多份配置里的源合并成一份：按 id 去重，`collectOnly` 取**或**。
 *
 * 为什么需要：同一所学校可能有多个预设（`uestc.yaml` / `uestc-math.yaml`），
 * 而"要不要通知"必须按源判定一次 —— 重复的源会让"静默提示"数两遍、
 * 甚至让"只采集"的标记被另一份预设覆盖掉。
 */
export function mergeSources(...groups: SourceConfig[][]): SourceConfig[] {
  const byId = new Map<string, SourceConfig>();
  for (const group of groups) {
    for (const s of group) {
      const prev = byId.get(s.id);
      byId.set(s.id, prev ? { ...prev, collectOnly: prev.collectOnly || s.collectOnly } : s);
    }
  }
  return [...byId.values()];
}

export function loadAllSchoolSources(dir = path.join('config', 'schools')): SourceConfig[] {
  const out: SourceConfig[] = [];
  for (const f of presetFiles(dir)) {
    try {
      out.push(...loadConfig(f).sources);
    } catch {
      /* 某个预设写坏了不该让日报整体失败（可能正被人编辑） */
    }
  }
  return out;
}

/**
 * 列出 `config/schools/` 下的预设文件。当前目录没有就退回包内置的预设
 * （npm 包场景，`npx notice-radar` 是在用户自己目录里跑的）。
 */
function presetFiles(dir: string): string[] {
  const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const dirs = [dir, path.join(pkgRoot, dir)].filter((d, i, all) => all.indexOf(d) === i);

  for (const d of dirs) {
    let files: string[] = [];
    try {
      files = fs.readdirSync(d).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'));
    } catch {
      continue;
    }
    if (files.length) return files.map((f) => path.join(d, f));
  }
  return [];
}

/**
 * 读全部学校预设，**按学校分组**（同一所学校的多个预设合并，如 `uestc.yaml` + `uestc-math.yaml`）。
 *
 * 为什么不复用 `loadAllSchoolSources()`：那个把所有学校的源按 id 并成一个数组，而 `sourceId`
 * 只在**一份配置内**唯一 —— 实测 `jwc-tzgg` 出现在 9 所学校的预设里，按 id 合并会把它们当成同一个源。
 * 要按学校分别统计成功率时，必须保留"这份源属于哪所学校"。
 */
export function loadSchoolConfigs(dir = path.join('config', 'schools')): RadarConfig[] {
  const bySchool = new Map<string, RadarConfig>();
  /** 学校的显示名以 `<school>.yaml` 为准 —— 否则 uestc 会被 uestc-math.yaml 的"数学科学学院"顶掉 */
  const canonical = new Set<string>();
  for (const file of presetFiles(dir)) {
    let cfg: RadarConfig;
    try {
      cfg = loadConfig(file);
    } catch {
      continue; // 某个预设写坏了不该让整体失败（可能正被人编辑）
    }
    const isCanonical = path.basename(file).replace(/\.ya?ml$/, '') === cfg.school;
    const prev = bySchool.get(cfg.school);
    if (!prev) {
      bySchool.set(cfg.school, cfg);
      if (isCanonical) canonical.add(cfg.school);
      continue;
    }
    const keepPrevName = canonical.has(cfg.school) || !isCanonical;
    bySchool.set(cfg.school, {
      ...prev,
      name: keepPrevName ? prev.name : cfg.name,
      sources: mergeSources(prev.sources, cfg.sources),
    });
    if (isCanonical) canonical.add(cfg.school);
  }
  return [...bySchool.values()];
}
