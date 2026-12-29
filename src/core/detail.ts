/**
 * 详情页正文 → 截止日期。
 *
 * 为什么值得单独跑一趟：实测线上 386 条真实归档里，标题带明确截止日的 **0 条**，
 * 而正文里「退课时间：10月26日12时至10月30日12时」「报名截止时间：11月1日」
 * 这种写法很常见。最初那版只从标题抽（issue #4），在真实数据上一条都没命中。
 *
 * 成本控制：
 *   - 只对标题命中"办事"动作词的新通知抓一次，一轮通常 0-3 条
 *   - 抓失败就当没有截止日，绝不因为拿不到而丢掉这条通知
 *   - 抓取沿用 fetch.ts 的超时与 UA，不额外增加对学校站点的压力
 */
import * as cheerio from 'cheerio';
import { fetchHtml } from './fetch.ts';
import { extractDeadlineFromBody, isActionableTitle } from './deadline.ts';
import type { Deadline } from './deadline.ts';
import { parseDateLoose, resolveUrl } from './normalize.ts';

/** 剥掉脚本、样式、注释与标签，留可读文本。 */
export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface DetailOptions {
  timeoutMs?: number;
  now?: Date;
}

function bjDateOf(date: Date): string {
  return new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 10);
}

/**
 * 从详情页 HTML 中提取发布日期（YYYY-MM-DD），按置信度 5 层降级：
 *   1. <meta> / JSON-LD 发布日期字段
 *   2. <time datetime="...">
 *   3. 明确发布标签（发布时间/发表时间/发布日期/发稿时间/发文时间/成文日期/录入时间/出版日期/更新时间）
 *   4. 信息栏裸「时间：」「日期：」（避开报名时间与起止区间）
 *   5. 短元信息容器（仅 1 个完整日期，且为纯日期或伴随来源/点击/发布等元信息词）
 *
 * 所有候选统一过 parseDateLoose（拒绝非法与未来日期）及可选 capDate 上限。
 */
export function extractPublishDateFromHtml(
  html: string,
  options: { now?: Date; capDate?: string } = {},
): string | null {
  const now = options.now ?? new Date();
  const cap = options.capDate && options.capDate < bjDateOf(now) ? options.capDate : bjDateOf(now);
  const accept = (raw: string | null | undefined): string | null => {
    const parsed = parseDateLoose(raw, now);
    if (!parsed) return null;
    return parsed <= cap ? parsed : null;
  };

  const $ = cheerio.load(html);

  // 1) <meta> 与 JSON-LD
  const metaSelectors = [
    'meta[name="PubDate" i]',
    'meta[name="publishdate" i]',
    'meta[property="article:published_time" i]',
    'meta[name="DC.date.issued" i]',
    'meta[itemprop="datePublished" i]',
  ];
  for (const sel of metaSelectors) {
    const content = $(sel).attr('content');
    const hit = accept(content);
    if (hit) return hit;
  }

  let jsonLdHit: string | null = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    if (jsonLdHit) return;
    const raw = $(el).text();
    const m = /"(?:datePublished|pubDate)"\s*:\s*"([^"]+)"/i.exec(raw);
    if (m) jsonLdHit = accept(m[1]);
  });
  if (jsonLdHit) return jsonLdHit;

  // 2) <time datetime="...">
  let timeHit: string | null = null;
  $('time[datetime]').each((_, el) => {
    if (timeHit) return;
    timeHit = accept($(el).attr('datetime'));
  });
  if (timeHit) return timeHit;

  const text = htmlToText(html);
  const fullDatePat = '(\\d{4}\\s*[-/.年]\\s*\\d{1,2}\\s*[-/.月]\\s*\\d{1,2})';

  // 3) 明确发布标签
  const head6k = text.slice(0, 6000);
  const explicitRe = new RegExp(
    `(?:发布时间|发表时间|发布日期|发稿时间|发文时间|成文日期|录入时间|出版日期)\\s*[:：]\\s*${fullDatePat}`,
  );
  const explicitMatch = explicitRe.exec(head6k);
  if (explicitMatch) {
    const hit = accept(explicitMatch[1]);
    if (hit) return hit;
  }

  const updateRe = new RegExp(`更新时间\\s*[:：]\\s*${fullDatePat}`);
  const updateMatch = updateRe.exec(head6k);
  if (updateMatch) {
    const hit = accept(updateMatch[1]);
    if (hit) return hit;
  }

  // 4) 信息栏裸「时间：」「日期：」（排除动作词前缀与起止日期区间）
  const head4k = text.slice(0, 4000);
  const bareRe = new RegExp(
    `(?:^|[\\s|｜/·])(?:时间|日期)\\s*[:：]\\s*${fullDatePat}(?!\\s*(?:日)?\\s*(?:至|到|~|～|-|—))`,
    'g',
  );
  let bareMatch: RegExpExecArray | null;
  while ((bareMatch = bareRe.exec(head4k)) !== null) {
    const hit = accept(bareMatch[1]);
    if (hit) return hit;
  }

  // 5) 短元信息容器（排除 nav/header/footer 导航与含多个日期的列表页）
  const infoSelector = '[class*="info"], [class*="meta"], [class*="time"], [class*="date"], [class*="subtitle"], [class*="author"]';
  const dateGlobal = /\d{4}\s*[-/.年]\s*\d{1,2}\s*[-/.月]\s*\d{1,2}/g;
  const metaKeyword = /(?:来源|作者|点击|浏览|编辑|发布|发表|日期|时间|次)/;
  const pureDateOnly = /^\s*\d{4}\s*[-/.年]\s*\d{1,2}\s*[-/.月]\s*\d{1,2}\s*(?:日)?\s*(?:\d{1,2}:\d{2}(?::\d{2})?)?\s*$/;

  let containerHit: string | null = null;
  $(infoSelector).each((_, el) => {
    if (containerHit) return;
    if ($(el).closest('nav, header, footer').length > 0) return;
    const nodeText = $(el).text().replace(/\s+/g, ' ').trim();
    if (!nodeText || nodeText.length > 160) return;
    const dates = nodeText.match(dateGlobal);
    if (!dates || dates.length !== 1) return;
    if (/(?:至|截止)/.test(nodeText)) return;
    if (!pureDateOnly.test(nodeText) && !metaKeyword.test(nodeText)) return;
    containerHit = accept(dates[0]);
  });

  return containerHit;
}

/** 抓一条通知的详情页并抽发布日期。抓不到或未命中都返回 null。 */
export async function publishDateFromPage(
  url: string,
  options: DetailOptions & { capDate?: string } = {},
): Promise<string | null> {
  try {
    const res = await fetchHtml(url, options.timeoutMs ? { timeoutMs: options.timeoutMs } : {});
    return extractPublishDateFromHtml(res.html, { now: options.now, capDate: options.capDate });
  } catch {
    return null;
  }
}

/**
 * 批量为缺失发布日期的通知回补 date（绝不改动 id）。
 * 返回新数组，顺序保持不变；成功回补时同时清除已解决的 dateSuspect。
 */
export async function withPublishDates<
  T extends { url: string; date?: string | null; firstSeenAt?: string; dateSuspect?: string },
>(
  items: T[],
  options: { limit?: number; concurrency?: number; timeoutMs?: number; now?: Date } = {},
): Promise<T[]> {
  const limit = options.limit ?? 12;
  const concurrency = options.concurrency ?? 3;
  const targets = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !item.date && /^https?:\/\//i.test(item.url))
    .slice(0, limit);
  if (!targets.length) return items;

  const out = items.slice();
  let cursor = 0;
  const worker = async () => {
    while (cursor < targets.length) {
      const slot = targets[cursor++];
      const seenAt = slot.item.firstSeenAt ? new Date(slot.item.firstSeenAt) : undefined;
      const capDate = seenAt && Number.isFinite(seenAt.getTime()) ? bjDateOf(seenAt) : undefined;
      const date = await publishDateFromPage(slot.item.url, {
        timeoutMs: options.timeoutMs,
        now: options.now,
        capDate,
      });
      if (date) {
        const next: T = { ...slot.item, date };
        if ('dateSuspect' in next) delete (next as { dateSuspect?: string }).dateSuspect;
        out[slot.index] = next;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker));
  return out;
}

/** 抓一条通知的详情页并抽截止日。抓不到、正文里没有，都返回 null。 */
export async function deadlineFromPage(url: string, options: DetailOptions = {}): Promise<Deadline | null> {
  try {
    const res = await fetchHtml(url, options.timeoutMs ? { timeoutMs: options.timeoutMs } : {});
    return extractDeadlineFromBody(htmlToText(res.html), options.now);
  } catch {
    return null;
  }
}

/**
 * 给一批通知补截止日：只挑"办事型"标题，最多 limit 条，并发受限。
 * 返回新数组（不改原对象），顺序保持不变。
 */
export async function withDeadlines<T extends { title: string; url: string; deadline?: string; date?: string | null }>(
  items: T[],
  options: { limit?: number; concurrency?: number; timeoutMs?: number; now?: Date } = {},
): Promise<T[]> {
  const limit = options.limit ?? 20;
  const concurrency = options.concurrency ?? 3;
  const targets = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !item.deadline && isActionableTitle(item.title))
    .slice(0, limit);
  if (!targets.length) return items;

  const out = items.slice();
  let cursor = 0;
  const worker = async () => {
    while (cursor < targets.length) {
      const slot = targets[cursor++];
      // 参照时刻用这条通知自己的发布日期，而不是"现在"。
      // 否则归档回填时，「2025-2026-2学期退课（3月7日截止）」会被跨年推断推成明年，
      // 变成一条"还有半年才截止"的假提醒。截止日永远是相对发布日期说的。
      const ref = slot.item.date ? new Date(`${slot.item.date}T12:00:00+08:00`) : options.now;
      const deadline = await deadlineFromPage(slot.item.url, { timeoutMs: options.timeoutMs, now: ref });
      if (deadline) out[slot.index] = { ...slot.item, deadline: deadline.date };
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker));
  return out;
}

export interface NoticeAttachment {
  name: string;
  url: string;
}

const ATTACHMENT_EXT_RE = /\.(?:pdf|docx?|xlsx?|pptx?|zip|rar)(?:$|[?#])/i;
const ACTION_LINK_TEXT_RE = /(?:报名|选课|申报|填报|系统|入口|登录|问卷|表单|查询|网办)/;
const NON_HTTP_RE = /^(?:javascript|mailto|tel|data):/i;

/**
 * 从详情页正文提取附件直链（排除 nav/header/footer，按 URL 去重，最多 5 个）。
 */
export function extractAttachmentsFromHtml(html: string, baseUrl: string): NoticeAttachment[] {
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const out: NoticeAttachment[] = [];

  $('a[href]').each((_, el) => {
    if (out.length >= 5) return;
    if ($(el).closest('nav, header, footer').length > 0) return;
    const rawHref = ($(el).attr('href') ?? '').trim();
    if (!rawHref || rawHref.startsWith('#') || NON_HTTP_RE.test(rawHref)) return;
    const name = $(el).text().replace(/\s+/g, ' ').trim();
    const looksLikeFile = ATTACHMENT_EXT_RE.test(rawHref) || ATTACHMENT_EXT_RE.test(name);
    const looksLikeAttachmentText = /附件/.test(name) && /download|attach|file|upload|\.(?:pdf|doc|xls|ppt|zip|rar)/i.test(rawHref);
    if (!looksLikeFile && !looksLikeAttachmentText) return;

    const abs = resolveUrl(rawHref, baseUrl, '');
    if (!/^https?:\/\//i.test(abs) || seen.has(abs)) return;
    seen.add(abs);
    let fallbackName = '附件';
    try {
      const seg = decodeURIComponent(new URL(abs).pathname.split('/').filter(Boolean).pop() ?? '');
      if (seg) fallbackName = seg;
    } catch { /* ignore */ }
    out.push({ name: (name || fallbackName).slice(0, 60), url: abs });
  });

  return out;
}

/**
 * 从详情页正文提取首个关键办事入口链接（报名/选课/填报/系统/查询等）。
 */
export function extractActionUrlFromHtml(html: string, baseUrl: string): string | undefined {
  const $ = cheerio.load(html);
  let selfNorm = '';
  try { selfNorm = new URL(baseUrl).href.split('#')[0]; } catch { selfNorm = baseUrl; }

  let hit: string | undefined;
  $('a[href]').each((_, el) => {
    if (hit) return;
    if ($(el).closest('nav, header, footer').length > 0) return;
    const rawHref = ($(el).attr('href') ?? '').trim();
    if (!rawHref || rawHref.startsWith('#') || NON_HTTP_RE.test(rawHref)) return;
    if (ATTACHMENT_EXT_RE.test(rawHref)) return;
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (!text || text.length > 48 || !ACTION_LINK_TEXT_RE.test(text)) return;

    const abs = resolveUrl(rawHref, baseUrl, '');
    if (!/^https?:\/\//i.test(abs)) return;
    const absNorm = abs.split('#')[0];
    if (absNorm === selfNorm) return;
    hit = abs;
  });

  return hit;
}

export interface ExtractedDetail {
  date: string | null;
  deadline: string | null;
  attachments: NoticeAttachment[];
  actionUrl?: string;
}

/** 一次解析详情页 HTML，同时抽取发布日、截止日、附件清单与办事入口。 */
export function extractDetailFromHtml(
  html: string,
  options: { url: string; title?: string; now?: Date; capDate?: string },
): ExtractedDetail {
  const date = extractPublishDateFromHtml(html, { now: options.now, capDate: options.capDate });
  const deadlineRef = date ? new Date(`${date}T12:00:00+08:00`) : options.now;
  const deadline =
    !options.title || isActionableTitle(options.title)
      ? extractDeadlineFromBody(htmlToText(html), deadlineRef)?.date ?? null
      : null;
  const attachments = extractAttachmentsFromHtml(html, options.url);
  const actionUrl = extractActionUrlFromHtml(html, options.url);
  return { date, deadline, attachments, ...(actionUrl ? { actionUrl } : {}) };
}

/**
 * 统一详情页增强：对每条候选**仅发起 1 次 HTTP 请求**，同时回补
 * 发布日期（缺失时）、截止日期（办事型且缺失时）、附件清单与办事入口。
 * 返回新数组，绝不改动 id；成功补出 date 时清除已解决的 dateSuspect。
 */
export async function enrichNoticeDetails<
  T extends {
    title: string;
    url: string;
    date?: string | null;
    deadline?: string;
    firstSeenAt?: string;
    dateSuspect?: string;
    attachments?: NoticeAttachment[];
    actionUrl?: string;
  },
>(
  items: T[],
  options: { limit?: number; concurrency?: number; timeoutMs?: number; now?: Date } = {},
): Promise<T[]> {
  const limit = options.limit ?? 12;
  const concurrency = options.concurrency ?? 3;
  const targets = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => {
      if (!/^https?:\/\//i.test(item.url)) return false;
      const needDate = !item.date;
      const needDeadline = !item.deadline && isActionableTitle(item.title);
      const needAttachments = !item.attachments || item.attachments.length === 0;
      const needAction = !item.actionUrl && isActionableTitle(item.title);
      return needDate || needDeadline || needAttachments || needAction;
    })
    .slice(0, limit);
  if (!targets.length) return items;

  const out = items.slice();
  let cursor = 0;
  const worker = async () => {
    while (cursor < targets.length) {
      const slot = targets[cursor++];
      const cur = slot.item;
      try {
        const res = await fetchHtml(cur.url, options.timeoutMs ? { timeoutMs: options.timeoutMs } : {});
        const seenAt = cur.firstSeenAt ? new Date(cur.firstSeenAt) : undefined;
        const capDate = seenAt && Number.isFinite(seenAt.getTime()) ? bjDateOf(seenAt) : undefined;
        const detail = extractDetailFromHtml(res.html, {
          url: cur.url,
          title: cur.title,
          now: options.now,
          capDate,
        });
        let changed = false;
        const next: T = { ...cur };
        if (!next.date && detail.date) {
          next.date = detail.date;
          if ('dateSuspect' in next) delete (next as { dateSuspect?: string }).dateSuspect;
          changed = true;
        }
        if (!next.deadline && detail.deadline) {
          next.deadline = detail.deadline;
          changed = true;
        }
        if ((!next.attachments || next.attachments.length === 0) && detail.attachments.length > 0) {
          next.attachments = detail.attachments;
          changed = true;
        }
        if (!next.actionUrl && detail.actionUrl && isActionableTitle(next.title)) {
          next.actionUrl = detail.actionUrl;
          changed = true;
        }
        if (changed) out[slot.index] = next;
      } catch {
        // 单条详情失败不影响主流程
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker));
  return out;
}