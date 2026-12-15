import { load } from 'cheerio';
import type { CheerioAPI } from 'cheerio';
import type { Adapter, AdapterContext } from './index.ts';
import type { SourceConfig } from '../core/config.ts';
import { dateFromUrl, makeId, normalizeTitle, parseDateLoose, resolveUrl, stripTitleDate } from '../core/normalize.ts';
import type { Notice } from '../types.ts';

/**
 * 通用列表页适配器：90% 的学校用这个就够了，选择器写在 YAML 里。
 * 选择器语法：`a` 取文本，`a@title` / `a@href` 取属性；`@href`（@ 在开头）
 * 取本元素自己的属性——合工大首页那种"条目本身就是 <a>"的列表要用。
 */
export function pick($: CheerioAPI, el: unknown, spec: string | undefined): string {
  if (!spec) return '';
  const at = spec.lastIndexOf('@');
  const selector = at > 0 ? spec.slice(0, at) : at === 0 ? '' : spec;
  const attr = at >= 0 ? spec.slice(at + 1) : '';
  const node = selector ? $(el as never).find(selector).first() : $(el as never);
  if (node.length === 0) return '';
  const value = attr ? (node.attr(attr) ?? '') : node.text();
  return normalizeTitle(value);
}

export const htmlListAdapter: Adapter = {
  name: 'html-list',
  parse({ source, school, html }: AdapterContext): Notice[] {
    const selectors = source.selectors;
    if (!selectors) throw new Error(`源 ${source.id} 缺少 selectors`);
    const $ = load(html);
    const base = source.baseUrl ?? source.url;
    const out: Notice[] = [];
    const seen = new Set<string>();

    $(selectors.item).each((_, el) => {
      const rawTitle = pick($, el, selectors.title);
      if (!rawTitle) return;
      const href = selectors.link ? pick($, el, selectors.link) : '';
      const url = resolveUrl(href, base, source.url);
      // 标题选择器常把日期块一起抓进来（「12.29 2025 …公示」）：剥掉并抽出日期，
      // 它带明确年份，比单独的日期选择器更可信（旧解析丢年份补当前年正是错年主因）。
      const stripped = stripTitleDate(rawTitle);
      const title = stripped.title;
      let date = stripped.date ?? (selectors.date ? parseDateLoose(pick($, el, selectors.date)) : null);
      if (!date && selectors.dateFromLink) {
        const m = new RegExp(selectors.dateFromLink).exec(url);
        if (m && m[1] && m[2] && m[3]) date = parseDateLoose(`${m[1]}-${m[2]}-${m[3]}`);
      }
      // 还没有日期时从链接里抠（博达 CMS 的链接形如 /2026/0930/xxx/page.htm）
      if (!date) date = dateFromUrl(url);
      const tag = selectors.tag ? pick($, el, selectors.tag) || null : null;
      const id = makeId(source.id, title, date);
      if (seen.has(id)) return;
      seen.add(id);
      out.push({
        id,
        sourceId: source.id,
        sourceName: source.name,
        school,
        title,
        url,
        date,
        tag,
        category: source.category ?? null,
      });
    });

    return out;
  },
};

/**
 * 从列表页 HTML 里抽「下一页」链接（翻页跟链用，issue #7）。
 * 没配 selectors.nextPage、或页内没有下页链接时返回 null（调用方停在当前页）。
 */
export function nextPageUrl(html: string, source: SourceConfig): string | null {
  const spec = source.selectors?.nextPage;
  if (!spec) return null;
  const $ = load(html);
  const href = pick($, $.root(), spec);
  if (!href) return null;
  const base = source.baseUrl ?? source.url;
  return resolveUrl(href, base, source.url);
}
