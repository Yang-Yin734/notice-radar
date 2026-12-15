import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collapseDuplicateNotices, fixNoticeDate, makeId, normalizeTitle, parseDateLoose, resolveUrl, stripTitleDate } from '../src/core/normalize.ts';
import { evaluate } from '../src/core/filter.ts';
import { emptyState, markSeen, splitNew, dedupeAcrossSources } from '../src/core/dedupe.ts';
import type { Notice } from '../src/types.ts';

test('parseDateLoose：吃得下国内高校常见的各种日期写法', () => {
  assert.equal(parseDateLoose('2026/09/02'), '2026-09-02');
  assert.equal(parseDateLoose('2026-9-2'), '2026-09-02');
  assert.equal(parseDateLoose('2026.09.02'), '2026-09-02');
  assert.equal(parseDateLoose('2026年9月2日'), '2026-09-02');
  assert.equal(parseDateLoose('30 2026.10'), '2026-10-30', '日在前、年月在后（同济 .li-data 写法）');
  assert.equal(parseDateLoose('发布时间：2026-09-02 10:30'), '2026-09-02');
  const dec15 = new Date('2026-12-15T12:00:00+08:00');
  // 月日与年份分块：年份不能丢（错年主因，2026-12-15 实测样本）
  assert.equal(parseDateLoose('12.29 2025', dec15), '2025-12-29', '黄淮学院样本');
  assert.equal(parseDateLoose('12.29 2022', dec15), '2022-12-29', '北京工商大学样本');
  assert.equal(parseDateLoose('12.24 2025', dec15), '2025-12-24', '川北医学院样本');
  assert.equal(parseDateLoose('12.24 2024', dec15), '2024-12-24', '湖北民族大学样本');
  assert.equal(parseDateLoose('12-15 2026', dec15), '2026-12-15');
  assert.equal(parseDateLoose('12/08 2026', dec15), '2026-12-08');
  assert.equal(parseDateLoose('2025 12.29', dec15), '2025-12-29');
  // 月日无年份：补当前年后明显在未来 → 回退一年；正常近期日期不回退
  assert.equal(parseDateLoose('12-29', dec15), '2025-12-29', '下旬日期在中旬抓到只能是去年的');
  assert.equal(parseDateLoose('12-14', dec15), '2026-12-14', '昨天的不回退');
  assert.equal(parseDateLoose('09-02', dec15), '2026-09-02');
  assert.equal(parseDateLoose('09-02', new Date('2026-01-01T12:00:00+08:00')), '2025-09-02');
  // 零容忍：补年只晚一天也要回退（三峡大学样本：12-15 抓到列表「12-16」）
  assert.equal(parseDateLoose('12-16', dec15), '2025-12-16', '明天不许冒充已发布');
  assert.equal(parseDateLoose('12-15', dec15), '2026-12-15', '今天的不回退');
  // 跨年边界：12-31 抓到「01-01」补当年是明天 → 回退上一年；01-01 当天抓到不回退
  assert.equal(parseDateLoose('01-01', new Date('2026-12-31T12:00:00+08:00')), '2026-01-01');
  assert.equal(parseDateLoose('01-01', new Date('2027-01-01T12:00:00+08:00')), '2027-01-01');
  assert.equal(parseDateLoose('12-31', new Date('2027-01-01T12:00:00+08:00')), '2026-12-31');
  // 带年份的未来日期不采信，宁可无日期也不顶到最前；只晚一天同样不采信
  assert.equal(parseDateLoose('2026-12-16', dec15), null, '带年份标明天也不采信');
  assert.equal(parseDateLoose('12.16 2026', dec15), null, '分块形态标明天也不采信');
  assert.equal(parseDateLoose('2026-12-29', dec15), null);
  assert.equal(parseDateLoose('11/30 2026', new Date('2026-01-01T12:00:00+08:00')), null);
  assert.equal(parseDateLoose(''), null);
  assert.equal(parseDateLoose(null), null);
  assert.equal(parseDateLoose('没有任何日期'), null);
  assert.equal(parseDateLoose('2026/13/40'), null, '非法月日必须返回 null');
});

test('normalizeTitle / makeId：归一后 ID 稳定，改标题就换 ID', () => {
  assert.equal(normalizeTitle('  关于  退课\u200b 的通知 '), '关于退课的通知');
  assert.equal(normalizeTitle('学 术'), '学术', '汉字之间的排版空格要去掉');
  assert.equal(normalizeTitle('2026 年 通 知'), '2026 年通知', '汉字与数字之间的空格保留');
  const a = makeId('s1', '关于退课的通知', '2026-09-02');
  const b = makeId('s1', ' 关于退课的通知 ', '2026-09-02');
  assert.equal(a, b, '空白差异不该产生新 ID');
  assert.notEqual(a, makeId('s1', '关于退课的通知', null));
  assert.notEqual(a, makeId('s2', '关于退课的通知', '2026-09-02'));
  assert.match(a, /^[0-9a-f]{16}$/);
});

test('resolveUrl：相对链接补全，空链接与 # 退回列表页', () => {
  assert.equal(resolveUrl('/a.htm', 'https://x.edu.cn', 'https://x.edu.cn/list'),
    'https://x.edu.cn/a.htm');
  assert.equal(resolveUrl('https://y.com/b', 'https://x.edu.cn', 'https://x.edu.cn/list'),
    'https://y.com/b');
  assert.equal(resolveUrl('#', 'https://x.edu.cn', 'https://x.edu.cn/list'), 'https://x.edu.cn/list');
  assert.equal(resolveUrl('', 'https://x.edu.cn', 'https://x.edu.cn/list'), 'https://x.edu.cn/list');
});

test('evaluate：排除优先，包含为空则全放行', () => {
  const include = ['选课', '考试'];
  assert.equal(evaluate('关于退课及补选课的通知', include, []).pass, true);
  assert.equal(evaluate('关于招标采购的公告', include, []).reason, 'no-include');
  assert.equal(evaluate('关于考试用品的招标公告', include, ['招标']).reason, 'excluded');
  assert.equal(evaluate('任何标题', [], []).pass, true);
  assert.deepEqual(evaluate('关于选课的通知', include, []).hits, ['选课']);
});

test('dedupe：第二次运行不该重复报同一条通知', () => {
  const state = emptyState();
  const notice: Notice = {
    id: 'abc123', sourceId: 's1', sourceName: '源', school: 'x',
    title: '关于退课的通知', url: 'https://x.edu.cn/1', date: '2026-09-02', tag: null,
  };

  assert.equal(splitNew([notice], state).length, 1, '第一次应视为新通知');
  markSeen([notice], state);
  assert.equal(splitNew([notice], state).length, 0, '标记后再跑不该重复');
  assert.equal(state.seen['x:s1'].length, 1);
});

test('dedupe：窗口裁剪后状态不会无限增长', () => {
  const state = emptyState();
  const many: Notice[] = Array.from({ length: 10 }, (_, i) => ({
    id: `id${i}`, sourceId: 's1', sourceName: '源', school: 'x',
    title: `通知 ${i}`, url: `https://x.edu.cn/${i}`, date: null, tag: null,
  }));
  markSeen(many, state, 5);
  assert.equal(state.seen['x:s1'].length, 5, '只保留最近 5 条');
  assert.equal(state.seen['x:s1'].at(-1), 'id9');
});

const notice = (over: Partial<Notice>): Notice => ({
  id: 'x', sourceId: 's', sourceName: '源', school: 'uestc',
  title: '标题', url: 'https://x.edu.cn/1', date: '2026-09-10', tag: null,
  ...over,
});

test('跨源去重：同一条通知挂在两个栏目时只报一次，并记下另一个来源', () => {
  const merged = dedupeAcrossSources([
    notice({ id: 'a', sourceId: 'jwc-important', sourceName: '教务处·重要公告', title: '电子科技大学2026年秋季学期微专业招生简章' }),
    notice({ id: 'b', sourceId: 'jwc-student', sourceName: '教务处·学生事务公告', title: '电子科技大学2026年秋季学期微专业招生简章' }),
  ]);

  assert.equal(merged.length, 1, '同标题同日期只保留一条');
  assert.deepEqual(merged[0].alsoIn, ['教务处·学生事务公告']);
  assert.equal(merged[0].sourceId, 'jwc-important', '保留首次出现的那条');
});

test('跨源去重：同标题不同日期（真的重发）仍各报一次', () => {
  const merged = dedupeAcrossSources([
    notice({ id: 'a', title: '关于选课的通知', date: '2026-09-01' }),
    notice({ id: 'b', title: '关于选课的通知', date: '2027-03-01' }),
  ]);
  assert.equal(merged.length, 2);
});

test('跨源去重：只有空白差异的标题视为同一条', () => {
  const merged = dedupeAcrossSources([
    notice({ id: 'a', title: '关于  退课 的通知' }),
    notice({ id: 'b', title: '关于退课 的通知', sourceId: 'other', sourceName: '另一个源' }),
  ]);
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].alsoIn, ['另一个源']);
});

test('stripTitleDate / fixNoticeDate：标题日期块剥离与存量自愈，id 不变', () => {
  const seen = '2026-12-15T05:06:23.101Z';
  assert.deepEqual(
    stripTitleDate('12.29 2025 计算机与人工智能学院 2025 年本科生转专业拟接收学生名单公示', new Date(seen)),
    { title: '计算机与人工智能学院 2025 年本科生转专业拟接收学生名单公示', date: '2025-12-29' },
  );
  assert.equal(stripTitleDate('2025-2026学年同济大学奖学金公示').date, null, '学年不是发布日期');
  const fixed = fixNoticeDate({
    id: 'abc', title: '12.29 2025 转专业拟接收名单公示', date: '2026-12-29',
    url: 'https://x.edu.cn/1.htm', firstSeenAt: seen,
  });
  assert.equal(fixed.id, 'abc', '纠正日期不能换 id，否则微信会重复推送');
  assert.equal(fixed.date, '2025-12-29');
  assert.equal(fixed.title, '转专业拟接收名单公示');
  const filled = fixNoticeDate({
    id: 'def', title: '关于考试的通知', date: null,
    url: 'https://x.edu.cn/2026/0930/c1/page.htm', firstSeenAt: seen,
  });
  assert.equal(filled.date, '2026-09-30', '无日期时从链接补');
  const suspect = fixNoticeDate({
    id: 'ghi', title: '关于考试的通知', date: '2027-01-01',
    url: 'https://x.edu.cn/2.htm', firstSeenAt: seen,
  });
  assert.equal(suspect.date, null, '无据的未来日期置空');
  assert.equal((suspect as { dateSuspect?: string }).dateSuspect, '2027-01-01');
  // 三峡大学样本：今天抓到、标明天发布 → 置空留痕，id 不变
  const tomorrow = fixNoticeDate({
    id: 'ctgu', title: '艺术学院关于发布2026年“挑战杯”大学生创业计划竞赛院内选拔赛的通知',
    date: '2026-12-16', url: 'https://ysxy.ctgu.edu.cn/content.jsp?wbnewsid=10150',
    firstSeenAt: '2026-12-15T05:07:15.237Z',
  }, new Date('2026-12-15T22:54:00+08:00'));
  assert.equal(tomorrow.id, 'ctgu');
  assert.equal(tomorrow.date, null, '标明天的一律不采信');
  assert.equal((tomorrow as { dateSuspect?: string }).dateSuspect, '2026-12-16');
  // 标今天、今天抓到：正常保留
  const today = fixNoticeDate({
    id: 'td', title: '关于考试的通知', date: '2026-12-15',
    url: 'https://x.edu.cn/3.htm', firstSeenAt: '2026-12-15T05:07:15.237Z',
  }, new Date('2026-12-15T22:54:00+08:00'));
  assert.equal(today.date, '2026-12-15');
});

test('collapseDuplicateNotices：错年版与修正版并存时折叠成一条', () => {
  const items = collapseDuplicateNotices([
    { id: 'old', school: 's', title: '12.29 2025 转专业公示名单', date: '2026-12-29', url: 'https://x.edu.cn/1.htm', firstSeenAt: '2026-12-15T05:00:00Z' },
    { id: 'new', school: 's', title: '转专业公示名单', date: '2025-12-29', url: 'https://x.edu.cn/1.htm', firstSeenAt: '2026-12-16T05:00:00Z' },
    { id: 'other', school: 's', title: '另一条完全不同的通知', date: '2026-12-10', url: 'https://x.edu.cn/2.htm', firstSeenAt: '2026-12-15T05:00:00Z' },
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].id, 'old', '保留更早的 id');
  assert.equal(items[0].date, '2025-12-29');
});

test('dedupe：日期修正后的同一条不算新通知，不重复推送', () => {
  const state = emptyState();
  const before: Notice = {
    id: 'old-id', sourceId: 's1', sourceName: '源', school: 'x',
    title: '12.29 2025 转专业拟接收名单公示', url: 'https://x.edu.cn/1.htm', date: '2026-12-29', tag: null,
  };
  markSeen([before], state);
  const after: Notice = { ...before, id: 'new-id', title: '转专业拟接收名单公示', date: '2025-12-29' };
  assert.equal(splitNew([after], state).length, 0);
});
