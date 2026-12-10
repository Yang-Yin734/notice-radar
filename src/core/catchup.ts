import type { SourceConfig } from './config.ts';

/**
 * 补抓加深（catch-up）：断档之后成功的那一轮，多抓几页，把断档期间发布
 * 的通知也捞回来，而不是只看第 1 页。
 *
 * 为什么需要：境外 runner 抓国内站点成功率只有三成多，两次成功抓取之间
 * 常隔一两天，极端时好几天。列表页每页只有 10–20 条，断档期间的新通知
 * 会把更早的顶出第 1 页 —— 下一轮成功时只抓第 1 页，那些被顶出去的
 * 就永久漏掉了（state 里没见过它们，之后也不会再出现）。
 *
 * 做法：按"上次成功距今多久"决定本轮抓几页。只对翻页机制已知可用的源
 * 加深（配了 selectors.nextPage 跟链、或 URL 里有 {page} 占位符）；
 * 对 ?page= 会被站点忽略的源（教务处新版、新闻网实测都这样），加深
 * 只是重复抓第 1 页，白白浪费请求，所以原样不动。
 */

export const CATCHUP_MAX_PAGES = 8;
/** 单次加深最多补几页（避免一次断档把一轮拖太久）。 */
export const CATCHUP_MAX_EXTRA = 4;
/** 每隔这么多天断档，多抓一页。 */
export const CATCHUP_DAYS_PER_PAGE = 2;

/** 这个源的翻页机制是否已知可用（跟链 nextPage，或 URL 里有 {page} 占位符）。 */
export function hasWorkingPagination(source: SourceConfig): boolean {
  if (source.selectors?.nextPage) return true;
  if (source.url.includes('{page}')) return true;
  return false;
}

/**
 * 算出某个源本轮应抓的页数。
 *
 * @param source 源配置（pages 为平时页数）
 * @param lastSuccessAt 上次成功抓取的时间（ISO 字符串）；null 表示从未成功过
 * @param now 本轮开始时间，默认现在
 *
 * 规则：断档 ≤ 1 天不加深；之后每 2 天多抓 1 页，最多补 4 页；总页数封顶 8 页。
 * 从未成功过按"断档很久"处理，多抓 2 页做首次兜底（反正 state 是空的，
 * 多抓到的都会是新通知，不会重复推送）。
 */
export function catchUpPages(
  source: SourceConfig,
  lastSuccessAt: string | null,
  now: Date = new Date(),
): number {
  const base = source.pages ?? 1;
  if (!hasWorkingPagination(source)) return base;
  if (!lastSuccessAt) return Math.min(base + 2, CATCHUP_MAX_PAGES);
  const gapMs = now.getTime() - Date.parse(lastSuccessAt);
  if (!Number.isFinite(gapMs) || gapMs <= 0) return base;
  const gapDays = gapMs / 86400000;
  if (gapDays <= 1) return base;
  const extra = Math.min(CATCHUP_MAX_EXTRA, Math.floor(gapDays / CATCHUP_DAYS_PER_PAGE));
  return Math.min(base + extra, CATCHUP_MAX_PAGES);
}

/**
 * 对一整份配置算出"被加深的源 → 本轮页数"。
 *
 * @param sources 本轮要跑的源
 * @param lastSuccessById 源 id → 上次成功时间（ISO 字符串）；缺失表示从未成功过
 * @param now 本轮开始时间
 * @returns 只有被加深的源才出现在结果里（便于调用方打日志和判断是否需要改配置）。
 */
export function catchUpPlan(
  sources: SourceConfig[],
  lastSuccessById: Map<string, string | null>,
  now: Date = new Date(),
): Map<string, number> {
  const plan = new Map<string, number>();
  for (const s of sources) {
    const effective = catchUpPages(s, lastSuccessById.get(s.id) ?? null, now);
    if (effective > (s.pages ?? 1)) plan.set(s.id, effective);
  }
  return plan;
}
