import fs from 'node:fs';
import path from 'node:path';
import type { Notice } from '../types.ts';
import { notifiable } from './tiers.ts';
import { collapseDuplicateNotices, contentCore, fixNoticeDate, sameEvent } from './normalize.ts';

/**
 * 历史归档：state.json 只记"见过哪些 ID"（为了去重），不保存内容。
 * 仪表盘要展示"这条通知什么时候第一次出现"，所以需要一份可累积的历史。
 *
 * 设计取舍：
 *   - 只存通知本身（标题/链接/日期/来源），不存正文 —— 体积小、也不涉及内容版权
 *   - 有上限（默认 20000 条），超了丢最旧的，避免仓库无限膨胀；
 *     裁剪时每所学校保底留最新 8 条——全国 800+ 所学校共用一份归档时，
 *     全局按日期裁剪会把整所学校（日期偏旧的那批）从归档里抹掉，
 *     选校目录里就只剩两百来所「已接入」，其余学校像没接过一样
 *   - 只在"真有新通知"时才写（和 state 同样的门控），所以不会每 20 分钟产生一次提交
 */

export interface HistoryItem extends Notice {
  /** 我们第一次看到它的时间（不是学校发布的时间） */
  firstSeenAt: string;
}

export interface History {
  version: number;
  updatedAt: string;
  items: HistoryItem[];
}

export const DEFAULT_HISTORY_FILE = path.join('data', 'history.json');
export const DEFAULT_CAP = 20000;
/** 裁剪时每所学校保底保留的最新条数（见文件头说明） */
export const PER_SCHOOL_FLOOR = 8;

export const emptyHistory = (): History => ({ version: 1, updatedAt: new Date(0).toISOString(), items: [] });

/**
 * 热数据切片：全站主包 `docs/dashboard-data.json` 只保留最近 `days` 天（默认 90 天）
 * 的条目，同时每所学校保底留最新 `perSchoolFloor` 条（默认 15 条），避免单文件随
 * 全国 800+ 所累积无限膨胀。分校 JSON 仍从完整 `data/history.json` 构建。
 */
export function sliceHotHistory<
  T extends { school?: string; date?: string | null; firstSeenAt?: string },
>(
  items: T[],
  options: { days?: number; perSchoolFloor?: number; now?: Date } = {},
): T[] {
  const days = options.days ?? 90;
  const perSchoolFloor = options.perSchoolFloor ?? 15;
  const now = options.now ?? new Date();
  const cutoff = new Date(now.getTime() - days * 86400000 + 8 * 3600000).toISOString().slice(0, 10);

  const keep = new Set<number>();
  const bySchool = new Map<string, { index: number; key: string }[]>();

  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    const day = it.date || (it.firstSeenAt ? it.firstSeenAt.slice(0, 10) : '');
    if (day && day >= cutoff) keep.add(i);
    const sid = it.school || 'default';
    let list = bySchool.get(sid);
    if (!list) {
      list = [];
      bySchool.set(sid, list);
    }
    list.push({ index: i, key: day || it.firstSeenAt || '' });
  }

  for (const list of bySchool.values()) {
    list.sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : a.index - b.index));
    for (const slot of list.slice(0, perSchoolFloor)) {
      keep.add(slot.index);
    }
  }

  return items.filter((_, i) => keep.has(i));
}

export function loadHistory(file: string = DEFAULT_HISTORY_FILE): History {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<History>;
    return {
      version: parsed.version ?? 1,
      updatedAt: parsed.updatedAt ?? new Date(0).toISOString(),
      items: Array.isArray(parsed.items) ? (parsed.items as HistoryItem[]) : [],
    };
  } catch {
    return emptyHistory();
  }
}

/**
 * 读归档，只保留「会通知」的条目。
 *
 * 为什么要下沉到读取层：2026-10 的评审发现 `stats` / `tiers` 两个诊断命令
 * 直接用 `loadHistory()` 拿全量，结果云端归档里 19 所学校（绝大多数是
 * collectOnly 的「只采集不通知」学校）混在一起，用户跑 `radr tiers`
 * 会看到别的学校的通知，误以为关键词表配错了。
 *
 * 刻意**不**套在 `dashboard` 上：仪表盘是聚合一站，全量是设计意图
 * （按校视图在 docs/schools/ 下，由 tools/build-schools.mjs 生成）。
 */
export function loadScopedHistory(
  file: string = DEFAULT_HISTORY_FILE,
  sources: { id: string; collectOnly?: boolean }[] = [],
): History {
  const history = loadHistory(file);
  return { ...history, items: notifiable(history.items, sources) };
}

export function saveHistory(history: History, file: string = DEFAULT_HISTORY_FILE): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(history, null, 2)}\n`, 'utf8');
}

/**
 * 追加新通知，并裁到上限。返回新增条数与"合并进已有条目"的条数。
 *
 * 两道去重：
 *   1. 按 id —— 同一源重复抓到同一条
 *   2. 按内容 —— 同一件事从另一个栏目抓到（`sameEvent`）
 *
 * 第 2 条是 2026-10 修的重复展示问题：归档原来只按 id 判重，而 id 含 sourceId，
 * 于是「成电讲坛 | Jack Dongarra」在 news-notice 与 news-academic 各存一条
 * （实测线上 386 条归档里就有这种成对条目）。用户看到的就是"同一条通知
 * 带着两个不同的来源标签"，推送那边也会分别报一次。
 *
 * 合并时不丢信息：新来源追加到 alsoIn，界面仍能显示"它还在哪些栏目挂着"。
 */
export function appendHistory(
  history: History,
  notices: Notice[],
  options: { at?: string; cap?: number } = {},
): { history: History; added: number; merged: number } {
  const at = options.at ?? new Date().toISOString();
  const cap = options.cap ?? DEFAULT_CAP;
  // 存量自愈：错年/日期块标题就地纠正（id 不变，不会重复推送），
  // 这样归档不必等一次性清理脚本，每轮抓取都会收敛。
  history.items = collapseDuplicateNotices(history.items);
  // 旧 ID 只哈希「源 id + 标题 + 日期」，没有学校。跨校同名公告可能撞 ID。
  // 归档按学校+原始 ID 判重；新撞车条目再给一个带学校前缀的展示 ID。
  const originalId = (item: { school: string; id: string }) =>
    item.id.startsWith(`${item.school}:`) ? item.id.slice(item.school.length + 1) : item.id;
  const known = new Set(history.items.map((i) => `${i.school}:${originalId(i)}`));
  const usedIds = new Set(history.items.map((i) => i.id));

  // 内容核 -> 已有条目（同核可能有多条：隔月重发的同名通知）
  const buckets = new Map<string, HistoryItem[]>();
  for (const item of history.items) {
    const core = `${item.school}\u001f${contentCore(item.title)}`;
    const list = buckets.get(core);
    if (list) list.push(item);
    else buckets.set(core, [item]);
  }

  let added = 0;
  let merged = 0;
  for (const notice of notices) {
    const identity = `${notice.school}:${notice.id}`;
    if (known.has(identity)) continue;
    known.add(identity);

    const core = `${notice.school}\u001f${contentCore(notice.title)}`;
    const twin = (buckets.get(core) ?? []).find((item) => sameEvent(item, notice));
    if (twin) {
      // 同一条的新抓取带着修正后的日期/干净标题时，采用新值（id 与 firstSeenAt 不变）。
      const fixed = fixNoticeDate({ ...notice, firstSeenAt: twin.firstSeenAt });
      if (fixed.date && fixed.date !== twin.date) twin.date = fixed.date;
      if (fixed.title && fixed.title.length >= 4) twin.title = fixed.title;
      const others = twin.alsoIn ?? [];
      if (notice.sourceName !== twin.sourceName && !others.includes(notice.sourceName)) others.push(notice.sourceName);
      twin.alsoIn = others;
      merged++;
      continue;
    }

    const id = usedIds.has(notice.id) ? `${notice.school}:${notice.id}` : notice.id;
    usedIds.add(id);
    // 入档前过一遍日期自愈：适配器若给出未来日期（如 RSS 预发），
    // 不能原样存进归档顶到列表最前，置空留 dateSuspect。
    const fresh: HistoryItem = fixNoticeDate({
      ...notice, id, firstSeenAt: (notice as HistoryItem).firstSeenAt ?? at,
    });
    history.items.push(fresh);
    const list = buckets.get(core);
    if (list) list.push(fresh);
    else buckets.set(core, [fresh]);
    added++;
  }

  // 日期新的在前；同一天按"第一次看到"的时间排
  history.items.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.firstSeenAt.localeCompare(a.firstSeenAt));
  if (history.items.length > cap) {
    // 先给每所学校保底留最新 PER_SCHOOL_FLOOR 条，再按新旧填满剩余额度。
    // 保底总量超过上限时按比例缩（小 cap 的测试/单校场景退化为纯按日期裁剪）。
    const schools = new Set(history.items.map((i) => i.school)).size;
    const floor = Math.max(1, Math.min(PER_SCHOOL_FLOOR, Math.floor(cap / Math.max(1, schools))));
    const kept = new Set<HistoryItem>();
    const perSchool = new Map<string, number>();
    for (const item of history.items) {
      const n = perSchool.get(item.school) ?? 0;
      if (n < floor) {
        kept.add(item);
        perSchool.set(item.school, n + 1);
      }
    }
    for (const item of history.items) {
      if (kept.size >= cap) break;
      kept.add(item);
    }
    history.items = history.items.filter((i) => kept.has(i));
  }

  history.updatedAt = at;
  history.version = 1;
  return { history, added, merged };
}

export interface SourceStat {
  sourceId: string;
  sourceName: string;
  count: number;
}

/** 每个源累计多少条（仪表盘用） */
export function countBySource(history: History): SourceStat[] {
  const map = new Map<string, SourceStat>();
  for (const item of history.items) {
    const hit = map.get(item.sourceId);
    if (hit) hit.count++;
    else map.set(item.sourceId, { sourceId: item.sourceId, sourceName: item.sourceName, count: 1 });
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

/** 最近若干天每天新增多少条（仪表盘的趋势条用） */
export function countByDay(history: History, days: number, now = new Date()): { day: string; count: number }[] {
  const buckets = new Map<string, number>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000);
    buckets.set(d.toISOString().slice(0, 10), 0);
  }
  for (const item of history.items) {
    const day = (item.firstSeenAt ?? '').slice(0, 10);
    if (buckets.has(day)) buckets.set(day, (buckets.get(day) ?? 0) + 1);
  }
  return [...buckets.entries()].map(([day, count]) => ({ day, count }));
}

export interface TagStat {
  tag: string;
  count: number;
}

export interface HistoryStats {
  total: number;
  /** 最早/最晚"我们第一次看到"的时间 */
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  bySource: SourceStat[];
  byTag: TagStat[];
  /** 最近 12 周每周新增 */
  byWeek: { week: string; count: number }[];
  /** 最近 6 个月每月新增 */
  byMonth: { month: string; count: number }[];
  /** 星期分布（0=周日）—— 看学校习惯哪天发通知 */
  byWeekday: { weekday: number; count: number }[];
  recent7: number;
  recent30: number;
  /** 单日最多新增 */
  busiestDay: { day: string; count: number } | null;
  activeDays: number;
  spanDays: number;
}

const isoWeek = (date: Date): string => {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
};

/** 把归档汇总成一份可直接展示/输出的统计。 */
export function summarize(history: History, now: Date = new Date()): HistoryStats {
  const items = history.items;

  const tagCounts = new Map<string, number>();
  const weekCounts = new Map<string, number>();
  const monthCounts = new Map<string, number>();
  const weekdayCounts = new Map<number, number>();
  const perDay = new Map<string, number>();
  const seenTimes: string[] = [];

  for (const item of items) {
    if (item.tag) tagCounts.set(item.tag, (tagCounts.get(item.tag) ?? 0) + 1);
    if (item.firstSeenAt) {
      seenTimes.push(item.firstSeenAt);
      const when = new Date(item.firstSeenAt);
      if (!Number.isNaN(when.getTime())) {
        const week = isoWeek(when);
        weekCounts.set(week, (weekCounts.get(week) ?? 0) + 1);
        const month = item.firstSeenAt.slice(0, 7);
        monthCounts.set(month, (monthCounts.get(month) ?? 0) + 1);
        weekdayCounts.set(when.getUTCDay(), (weekdayCounts.get(when.getUTCDay()) ?? 0) + 1);
      }
    }
    const day = (item.firstSeenAt ?? '').slice(0, 10);
    if (day) perDay.set(day, (perDay.get(day) ?? 0) + 1);
  }

  const dayMs = 86400000;
  const cutoff = (days: number) => new Date(now.getTime() - days * dayMs).toISOString();
  const recent7 = seenTimes.filter((t) => t >= cutoff(7)).length;
  const recent30 = seenTimes.filter((t) => t >= cutoff(30)).length;

  const sortedDays = [...perDay.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const seenSorted = [...seenTimes].sort();

  const last12Weeks: { week: string; count: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const week = isoWeek(new Date(now.getTime() - i * 7 * dayMs));
    last12Weeks.push({ week, count: weekCounts.get(week) ?? 0 });
  }
  const last6Months: { month: string; count: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const month = d.toISOString().slice(0, 7);
    last6Months.push({ month, count: monthCounts.get(month) ?? 0 });
  }

  const spanDays = seenSorted.length
    ? Math.max(
        1,
        Math.round((new Date(seenSorted[seenSorted.length - 1]).getTime() - new Date(seenSorted[0]).getTime()) / dayMs) + 1,
      )
    : 0;

  return {
    total: items.length,
    firstSeenAt: seenSorted[0] ?? null,
    lastSeenAt: seenSorted[seenSorted.length - 1] ?? null,
    bySource: countBySource(history),
    byTag: [...tagCounts.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count),
    byWeek: last12Weeks,
    byMonth: last6Months,
    byWeekday: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, count: weekdayCounts.get(weekday) ?? 0 })),
    recent7,
    recent30,
    busiestDay: sortedDays[0] ? { day: sortedDays[0][0], count: sortedDays[0][1] } : null,
    activeDays: perDay.size,
    spanDays,
  };
}

/** 把统计渲染成终端里好看的文本（radr stats）。 */
export function renderStats(stats: HistoryStats, name = '通知雷达'): string {
  const lines: string[] = [];
  const bar = (n: number, max: number, width = 18): string => {
    const filled = max > 0 ? Math.round((n / max) * width) : 0;
    return '█'.repeat(filled) + '·'.repeat(Math.max(0, width - filled));
  };
  const weekdayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  lines.push(`▸ ${name} 归档统计`);
  lines.push('');
  lines.push(`  累计归档      ${stats.total} 条`);
  if (stats.firstSeenAt) lines.push(`  最早一条      ${stats.firstSeenAt.slice(0, 16).replace('T', ' ')}`);
  if (stats.lastSeenAt) lines.push(`  最近一条      ${stats.lastSeenAt.slice(0, 16).replace('T', ' ')}`);
  lines.push(`  最近 7 天     ${stats.recent7} 条`);
  lines.push(`  最近 30 天    ${stats.recent30} 条`);
  lines.push(`  有新增的天数  ${stats.activeDays} / ${stats.spanDays} 天`);
  if (stats.busiestDay) lines.push(`  单日最多      ${stats.busiestDay.day}（${stats.busiestDay.count} 条）`);
  lines.push('');

  const maxSource = Math.max(1, ...stats.bySource.map((s) => s.count));
  lines.push('  按来源');
  for (const s of stats.bySource) lines.push(`    ${bar(s.count, maxSource)} ${String(s.count).padStart(4)}  ${s.sourceName}`);
  lines.push('');

  if (stats.byTag.length) {
    const maxTag = Math.max(1, ...stats.byTag.map((t) => t.count));
    lines.push('  按标签');
    for (const t of stats.byTag.slice(0, 10)) lines.push(`    ${bar(t.count, maxTag)} ${String(t.count).padStart(4)}  ${t.tag}`);
    lines.push('');
  }

  const maxWeek = Math.max(1, ...stats.byWeek.map((w) => w.count));
  lines.push('  最近 12 周');
  for (const w of stats.byWeek) lines.push(`    ${bar(w.count, maxWeek, 10)} ${String(w.count).padStart(3)}  ${w.week}`);
  lines.push('');

  const maxWeekday = Math.max(1, ...stats.byWeekday.map((d) => d.count));
  lines.push('  星期分布（发布规律）');
  for (const d of stats.byWeekday) {
    lines.push(`    ${bar(d.count, maxWeekday, 10)} ${String(d.count).padStart(3)}  ${weekdayNames[d.weekday]}`);
  }
  return lines.join('\n');
}
