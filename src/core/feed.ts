import type { Notice } from '../types.ts';

export interface FeedMeta {
  title: string;
  link: string;
  feedUrl: string;
  description: string;
  generatedAt: string;
}

const XML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

/** 清理 XML 1.0 不允许的控制字符并转义特殊符号。 */
export function escapeXml(input: string): string {
  return String(input ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/[&<>"']/g, (c) => XML_ESCAPES[c] ?? c);
}

/** 把 ISO 或 YYYY-MM-DD 日期转为合法的 RFC 822 时间字符串。 */
export function toRfc822(value?: string): string {
  const raw = String(value ?? '').trim();
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00+08:00` : raw;
  const ms = normalized ? Date.parse(normalized) : NaN;
  const date = Number.isFinite(ms) ? new Date(ms) : new Date();
  return date.toUTCString();
}

export type FeedNotice = Notice & { firstSeenAt?: string };

/** 渲染标准 RSS 2.0 XML（零第三方依赖）。 */
export function renderRssFeed(meta: FeedMeta, items: FeedNotice[], limit = 80): string {
  const slice = items.slice(0, Math.max(0, limit));
  const entries = slice
    .map((item) => {
      const descParts = [`来源：${item.sourceName}`];
      if (item.date) descParts.push(`发布日期：${item.date}`);
      if (item.deadline) descParts.push(`截止日期：${item.deadline}`);
      if (item.tag) descParts.push(`分类：${item.tag}`);
      const pub = toRfc822(item.firstSeenAt || item.date || meta.generatedAt);
      const cats = [item.sourceName, item.tag].filter((v): v is string => Boolean(v && v.trim()));
      return [
        '    <item>',
        `      <title>${escapeXml(item.title)}</title>`,
        `      <link>${escapeXml(item.url)}</link>`,
        `      <guid isPermaLink="false">${escapeXml(item.id)}</guid>`,
        `      <pubDate>${escapeXml(pub)}</pubDate>`,
        ...cats.map((c) => `      <category>${escapeXml(c)}</category>`),
        `      <description>${escapeXml(descParts.join(' | '))}</description>`,
        '    </item>',
      ].join('\n');
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(meta.title)}</title>`,
    `    <link>${escapeXml(meta.link)}</link>`,
    `    <atom:link href="${escapeXml(meta.feedUrl)}" rel="self" type="application/rss+xml" />`,
    `    <description>${escapeXml(meta.description)}</description>`,
    '    <language>zh-cn</language>',
    `    <lastBuildDate>${escapeXml(toRfc822(meta.generatedAt))}</lastBuildDate>`,
    entries,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}
