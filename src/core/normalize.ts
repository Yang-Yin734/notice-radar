import { createHash } from 'node:crypto';

/** 标题归一：去掉多余空白与零宽字符，让"同一条通知"在不同抓取里得到同一个 ID。 */
export function normalizeTitle(input: string): string {
  return (
    input
      .replace(/[\u200b-\u200d\ufeff]/g, '')
      .replace(/\s+/g, ' ')
      // 有些站点把中文逐字排版（「学 术」「关 于」），去掉汉字之间的空格
      .replace(/(?<=[\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '')
      .trim()
  );
}

/**
 * 内容核：只留"这件事是什么"，去掉虚词、栏目后缀、括号补充与标点。
 *
 * 为什么需要它：同一份通知挂在不同栏目时，标题常带不同的壳 ——
 * 「关于X的通知」/「关于开展X工作的通知」/「X（教务处）」。
 * 只做空白归一会把它们判成两条，于是同一件事被两个来源各报一次。
 *
 * 只用于判重，**不参与 makeId**：改这里不能让历史 ID 变掉。
 */
const contentCoreCache = new Map<string, string>();

export function contentCore(title: string): string {
  // 合并判重会对同一标题反复算内容核（776 校发布时是热点），缓存住。
  const cached = contentCoreCache.get(title);
  if (cached !== undefined) return cached;
  // 标题里并入的日期块（「12.29 2025 …」「… 2026-12-15」）不属于内容本身：
  // 剥掉后，存量旧标题与修正后的新标题才能判成同一件事，不会重复推送。
  const core = normalizeTitle(stripTitleDate(title, new Date('2100-01-01T00:00:00Z')).title)
    .replace(/^关于/, '')
    // 括号里的补充说明：栏目名、文号、承办单位
    .replace(/[（(][^）)]{0,40}[)）]/g, '')
    // 尾巴上的文种：通知/通告/公告/公示/通报，可带一个"的"
    .replace(/(的)?(通知|通告|公告|公示|通报)$/g, '')
    // "报名工作" 与 "报名" 在公文里是同一件事；这一步要在去掉文种之后做
    .replace(/工作$/, '')
    .replace(/[\s，,。.、：:；;！!？?\-—_·|~/\\]+/g, '');
  if (contentCoreCache.size > 60000) contentCoreCache.clear();
  contentCoreCache.set(title, core);
  return core;
}

/**
 * 两条通知是不是"同一件事"：内容核相同，且日期差不超过 toleranceDays 天。
 *
 * 容差是必需的：同一份通知挂首页那天和挂教务处那天常差一两天
 * （实测「全国大学英语四、六级考试报名」在 oaa-tzgg 记 09-14、jwc-tzgg 记 09-15）。
 * 真·重发（隔周/隔月再发一次同名通知）会远超出容差，仍会各报一次。
 */
export function sameEvent(
  a: { title: string; date?: string | null; dateSuspect?: string; school?: string; url?: string },
  b: { title: string; date?: string | null; dateSuspect?: string; school?: string; url?: string },
  toleranceDays = 2,
): boolean {
  if (a.school && b.school && a.school !== b.school) return false;
  const core = contentCore(a.title);
  if (core !== contentCore(b.title)) return false;
  // 「停电」「报名」这类短标题不足以证明是同一件事，即使发布日期接近也要核对原文。
  if (core.length < 6 && (!a.url || a.url !== b.url)) return false;
  // 同一原文链接 + 同一内容核 = 同一条，哪怕一边的日期曾被错年解析
  // （存量「2026-12-29」vs 修正后「2025-12-29」）：日期差再大也合并，
  // 否则日期一修正就变成「新通知」重复推送、归档里还会并存两条。
  if (core.length >= 6 && a.url && b.url && a.url === b.url && /^https?:\/\//i.test(a.url)) return true;
  // dateSuspect 是被置空的原标示日期：不展示，但判重时仍是同一条的线索
  // （双胞胎一条标明天被置空、另一条正常标今天，靠它才能认出是同一件事）。
  const da = a.date ?? a.dateSuspect ?? null;
  const db = b.date ?? b.dateSuspect ?? null;
  // 缺日期时只凭标题会误并隔周重发的同名公告，须有相同的原文链接。
  if (!da || !db) return Boolean(a.url && b.url && a.url === b.url);
  const diff = Math.abs(Date.parse(da) - Date.parse(db));
  return Number.isFinite(diff) && diff <= toleranceDays * 86400000;
}

/** 稳定 ID：源 + 标题 + 日期 的哈希前 16 位。改标题会变成新 ID，这是有意的（重发=新通知）。 */
export function makeId(sourceId: string, title: string, date: string | null): string {
  const basis = `${sourceId}|${normalizeTitle(title)}|${date ?? ''}`;
  return createHash('sha1').update(basis).digest('hex').slice(0, 16);
}

/**
 * 宽松日期解析：国内高校列表页的日期格式五花八门。
 * 支持 2026/09/02、2026-9-2、2026.09.02、2026年9月2日、
 * 「12.29 2025」月日与年份分块（黄淮学院等站的日期块排版）、
 * 「30 2026.10」日在前、09-02（补年，见下）。
 *
 * 两道防错年护栏（2026-12-15 实测：去年 12 月的公告被补成今年 12 月，
 * 变成「未来公告」顶到列表最前，北工商 2022 年的甚至显示 2026 年）：
 *   1. 月日无年份时补当前年，但补完只要晚于今天就回退一年——
 *      列表页挂的只会是已发布的公告，不会是明天的；
 *   2. 带年份的日期只要晚于今天就不采信（返回 null），
 *      宁可标「发布日期未知」，也不把未来日期顶到最前。
 * 未来日期零容忍：曾留 2 天容差，结果三峡大学列表「12-16」在 12-15
 * 被补成明天并排到最前（2026-12-15 晚用户实报），容差已去掉。
 * 「今天」按北京时间自然日算，与 deadline.ts 口径一致。
 */
export function parseDateLoose(input: string | null | undefined, now = new Date()): string | null {
  if (!input) return null;
  const text = input.replace(/[\u200b-\u200d\ufeff]/g, ' ').trim();
  if (!text) return null;

  const pad = (n: number) => String(n).padStart(2, '0');
  const valid = (y: number, m: number, d: number) =>
    m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100 &&
    // 2 月 30 日这类不存在的日期也要挡住
    new Date(Date.UTC(y, m - 1, d)).getUTCDate() === d;
  const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
  const bjToday = new Date(now.getTime() + 8 * 3600000);
  const limit = bjToday.toISOString().slice(0, 10);
  const accept = (y: number, m: number, d: number): string | null => {
    if (!valid(y, m, d)) return null;
    const out = ymd(y, m, d);
    return out <= limit ? out : null;
  };

  const full = /(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/.exec(text);
  if (full) return accept(Number(full[1]), Number(full[2]), Number(full[3]));

  // 月日与年份分块：「12.29 2025」「12-15 2026」「12/08 2026」。
  // 旧版只认月日、丢掉年份再补当前年——这正是错年的主因，必须先于短格式匹配。
  const monthDayYear = /(?:^|[^\d])(\d{1,2})\s*[.\/-]\s*(\d{1,2})\s+(\d{4})(?!\d)/.exec(text);
  if (monthDayYear) {
    const [a, b, y] = [Number(monthDayYear[1]), Number(monthDayYear[2]), Number(monthDayYear[3])];
    // 首数 >12 时只能是日在前（29.12 2025）；否则按国内站常见的月在前。
    return a > 12 ? accept(y, b, a) : accept(y, a, b);
  }

  // 年份与月日分块：「2025 12.29」
  const yearMonthDay = /(?:^|[^\d])(\d{4})\s+(\d{1,2})\s*[.\/-]\s*(\d{1,2})(?!\d)/.exec(text);
  if (yearMonthDay) return accept(Number(yearMonthDay[1]), Number(yearMonthDay[2]), Number(yearMonthDay[3]));

  // 日在前、年月在后：同济教务处 .li-data 是 "30 2026.10" 这种两块拼的写法。
  const dayFirst = /(\d{1,2})\s+(\d{4})\s*[-/.年]\s*(\d{1,2})/.exec(text);
  if (dayFirst) return accept(Number(dayFirst[2]), Number(dayFirst[3]), Number(dayFirst[1]));

  const short = /(?:^|[^\d])(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?:[^\d]|$)/.exec(text);
  if (short) {
    const [m, d] = [Number(short[1]), Number(short[2])];
    let y = bjToday.getUTCFullYear();
    if (!valid(y, m, d)) return null;
    // 补当前年后只要在未来（哪怕只晚一天）→ 这是去年的公告，回退一年。
    // 跨年同理：12-31 抓到「01-01」补当年是明天，回退到上一年 01-01。
    if (ymd(y, m, d) > limit) y -= 1;
    return accept(y, m, d);
  }

  return null;
}

/**
 * 剥掉标题里并入的日期块，并把日期抽出来。
 *
 * 很多源的 title 选择器会把日期块一起抓进来，存量标题形如：
 *   「12.29 2025 计算机与人工智能学院…公示」（前缀月日+年份）
 *   「2026-12-15 湖南科技大学…细则」「15 2026-12 关于…通知」
 *   「关于…通知 2026-12-15」（尾缀）
 *   「标题：…点击数：3290 发表时间：2026-11-16」（整行元信息）
 * 日期块留在标题里既难看、又让判重失灵；抽出来还能纠正错年/补上缺失日期。
 * 只剥明确形态，剥完标题太短（<4 字）就原样返回，避免误伤真标题。
 */
export function stripTitleDate(
  input: string,
  now = new Date(),
): { title: string; date: string | null } {
  let title = normalizeTitle(input);
  let date: string | null = null;

  const published = /发表时间[:：]?\s*(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})/.exec(title);
  if (published) {
    date = parseDateLoose(published[1], now);
    title = title
      .replace(/点击数[:：]?\s*\d+/g, ' ')
      .replace(/发表时间[:：]?\s*\d{4}[-/.]\d{1,2}[-/.]\d{1,2}.*$/, '')
      .replace(/^标题[:：]\s*/, '');
  }

  const prefixPatterns = [
    /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?![\d-])\s*/, // 2026-12-15 …
    /^\d{1,2}[.\/-]\d{1,2}\s+\d{4}(?!\d)\s*/, // 12.29 2025 …
    /^\d{1,2}\s+\d{4}[-/.]\d{1,2}(?!\d)\s*/, // 15 2026-12 …
    /^\d{4}\s+\d{1,2}[.\/-]\d{1,2}(?!\d)\s*/, // 2025 12.29 …
    /^\d{1,2}[-/.]\d{1,2}(?=\s)\s+/, // 12-15 …（无年份，补年回退）
  ];
  for (const pattern of prefixPatterns) {
    const m = pattern.exec(title);
    if (!m) continue;
    const rest = title.slice(m[0].length).trim();
    if (rest.length < 4) break;
    date = date ?? parseDateLoose(m[0], now);
    title = rest;
    break;
  }

  const trailing = /\s+\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\s*$/.exec(title);
  if (trailing) {
    const rest = title.slice(0, trailing.index).trim();
    if (rest.length >= 4) {
      date = date ?? parseDateLoose(trailing[0], now);
      title = rest;
    }
  }

  title = normalizeTitle(title);
  return title.length >= 4 ? { title, date } : { title: normalizeTitle(input), date };
}

/** 从原文链接里抠日期：博达等 CMS 的链接形如 /2026/0930/xxx/page.htm。 */
export function dateFromUrl(url: string | null | undefined, now = new Date()): string | null {
  if (!url) return null;
  const compact = /\/(20\d{2})\/(\d{2})(\d{2})\//.exec(url);
  if (compact) return parseDateLoose(`${compact[1]}-${compact[2]}-${compact[3]}`, now);
  const separated = /\/(20\d{2})[-_\/](\d{1,2})[-_\/](\d{1,2})(?=[\/_.-]|$)/.exec(url);
  if (separated) return parseDateLoose(`${separated[1]}-${separated[2]}-${separated[3]}`, now);
  return null;
}

/**
 * 存量条目日期自愈：标题日期块/链接日期能纠正的就地纠正，id 不变。
 *
 * 为什么 id 必须不变：微信推送与已读/收藏都按 id 记账，换 id 会被当成
 * 新通知重复推送。纠正只改 date/title，身份靠 id + 原文链接延续。
 * 纠不了的未来日期置空并留 dateSuspect，显示层标「发布日期未知」，
 * 不再顶到列表最前冒充最新。零容忍口径：date 不得晚于首次抓到的
 * 北京自然日，也不得晚于今天——今天抓到、标明天发布的（原站预发或
 * 月日补年补错）一律置空，原值留在 dateSuspect 里可查。
 */
export function fixNoticeDate<T extends { title: string; date?: string | null; url?: string; firstSeenAt?: string }>(
  item: T,
  realNow = new Date(),
): T {
  const seenAt = item.firstSeenAt ? new Date(item.firstSeenAt) : realNow;
  const now = Number.isFinite(seenAt.getTime()) ? seenAt : realNow;
  const stripped = stripTitleDate(item.title, now);
  let date = item.date ?? null;
  const extra: Record<string, unknown> = {};

  if (stripped.date && stripped.date !== date) {
    // 标题日期块带明确年份，是原站标示的发布日，比旧解析结果可信。
    date = stripped.date;
  } else if (!date) {
    date = dateFromUrl(item.url, now);
  }

  if (date) {
    const bjDay = (t: Date) => new Date(t.getTime() + 8 * 3600000).toISOString().slice(0, 10);
    const cap = bjDay(now) < bjDay(realNow) ? bjDay(now) : bjDay(realNow);
    if (date > cap) {
      extra.dateSuspect = date;
      date = null;
    }
  }

  if (stripped.title === item.title && date === (item.date ?? null) && !extra.dateSuspect) return item;
  return { ...item, ...extra, title: stripped.title, date };
}

/**
 * 折叠「同一条通知的两个版本」：同校 + 同原文链接 + 同内容核。
 * 日期修正前若正确版已被当新条目入档，归档里会并存错年版与修正版；
 * 保留首次抓到更早的那条（id 延续，已读/收藏/推送水位线不跳），
 * alsoIn 并集、日期取修正后的值。
 */
export function collapseDuplicateNotices<
  T extends { title: string; date?: string | null; url?: string; school?: string; firstSeenAt?: string; alsoIn?: string[] },
>(items: T[]): T[] {
  const byKey = new Map<string, T>();
  const out: T[] = [];
  for (const raw of items) {
    const item = fixNoticeDate(raw);
    const core = contentCore(item.title);
    const key = item.url && /^https?:\/\//i.test(item.url) && core.length >= 6
      ? `${item.school ?? ''}\u001f${item.url}\u001f${core}`
      : null;
    const keeper = key ? byKey.get(key) : undefined;
    if (!key || !keeper) {
      if (key) byKey.set(key, item);
      out.push(item);
      continue;
    }
    const alsoIn = new Set([...(keeper.alsoIn ?? []), ...(item.alsoIn ?? [])]);
    if (alsoIn.size) keeper.alsoIn = [...alsoIn];
    if (item.date && !keeper.date) keeper.date = item.date;
    if (item.firstSeenAt && (!keeper.firstSeenAt || item.firstSeenAt < keeper.firstSeenAt)) {
      keeper.firstSeenAt = item.firstSeenAt;
    }
  }
  return out;
}

/** 判断链接是否站内相对路径 */
export function isRelative(href: string): boolean {
  return !/^https?:\/\//i.test(href);
}

/** 用 baseUrl 把相对链接补全；baseUrl 缺失时退回列表页地址。 */
export function resolveUrl(href: string, baseUrl: string, fallback: string): string {
  const clean = (href ?? '').trim();
  if (!clean || clean === '#') return fallback;
  if (!isRelative(clean)) return clean;
  try {
    return new URL(clean, baseUrl).toString();
  } catch {
    return fallback;
  }
}
