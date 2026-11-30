import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../src/core/report.ts';
import type { Notice, SourceResult } from '../src/types.ts';

// 日报里的截止日角标（issue #4 的验收面）：
// 渲染函数自己用 new Date() 现算，所以测试里的日期要相对今天动态生成，
// 不能写死「9月30日」——写死的那天一过，断言就跟着过期。

/** 北京时间的今天往后/往前推 n 天，返回 [月, 日]（跨年也成立）。 */
function beijingMonthDay(offsetDays: number): [number, number] {
  const beijingNow = new Date(Date.now() + 8 * 60 * 60_000);
  const target = new Date(
    Date.UTC(
      beijingNow.getUTCFullYear(),
      beijingNow.getUTCMonth(),
      beijingNow.getUTCDate() + offsetDays,
    ),
  );
  return [target.getUTCMonth() + 1, target.getUTCDate()];
}

/** 北京时间的今天往后/往前推 n 天，返回 YYYY-MM-DD。 */
function beijingDate(offsetDays: number): string {
  const beijingNow = new Date(Date.now() + 8 * 60 * 60_000);
  const target = new Date(
    Date.UTC(
      beijingNow.getUTCFullYear(),
      beijingNow.getUTCMonth(),
      beijingNow.getUTCDate() + offsetDays,
    ),
  );
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(target.getUTCDate())}`;
}

const notice = (over: Partial<Notice>): Notice => ({
  id: 'n1',
  sourceId: 'jwc-important',
  sourceName: '教务处·重要公告',
  school: 'uestc',
  title: '普通通知',
  url: 'https://www.jwc.uestc.edu.cn/info/1/1.htm',
  date: '2026-11-30',
  tag: null,
  ...over,
});

const result = (items: Notice[]): SourceResult => ({
  sourceId: 'jwc-important',
  sourceName: '教务处·重要公告',
  url: 'https://www.jwc.uestc.edu.cn/tzgg.htm',
  adapter: 'html-list',
  ok: true,
  error: null,
  status: 200,
  bytes: 1000,
  tookMs: 100,
  items,
});

test('日报：标题里带截止日时显示「⏰ 剩 N 天」', () => {
  const [m, d] = beijingMonthDay(3);
  const fresh = [notice({ title: `请于${m}月${d}日前提交材料` })];
  const md = renderMarkdown([result(fresh)], fresh);
  assert.match(md, /⏰ 剩 3 天/, md);
});

test('日报：落库的截止日（正文里抓的）也显示倒计时', () => {
  const fresh = [notice({ title: '奖学金评定结果公示', deadline: beijingDate(3) })];
  const md = renderMarkdown([result(fresh)], fresh);
  assert.match(md, /⏰ 剩 3 天/, md);
});

test('日报：已过期的截止日显示「⏰ 已过期 N 天」', () => {
  const [m, d] = beijingMonthDay(-1);
  const fresh = [notice({ title: `请于${m}月${d}日前报名` })];
  const md = renderMarkdown([result(fresh)], fresh);
  assert.match(md, /⏰ 已过期 1 天/, md);
});

test('日报：没有截止日的标题不打角标', () => {
  const fresh = [notice({ title: '关于放假安排的通知' })];
  const md = renderMarkdown([result(fresh)], fresh);
  assert.doesNotMatch(md, /⏰/);
});
