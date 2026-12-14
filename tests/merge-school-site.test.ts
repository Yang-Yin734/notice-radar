import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error 工具脚本是 .mjs，没有类型声明；运行时由 Node 直接加载。
import { mergeSchoolData, renderSchoolFeed } from '../tools/merge-school-site.mjs';

const item = (over: Record<string, unknown> = {}) => ({
  id: 'a',
  sourceId: 'news-notice',
  sourceName: '新闻网·公告',
  school: 'uestc',
  title: '关于开展校园安全检查工作的通知',
  url: 'https://example.edu.cn/a',
  date: '2026-12-09',
  tag: null,
  alsoIn: [],
  firstSeenAt: '2026-12-09T01:00:00.000Z',
  unit: '新闻网',
  ...over,
});

const base = () => ({
  school: 'uestc',
  name: '电子科技大学',
  province: '四川省',
  city: '成都市',
  generatedAt: '2026-12-10T20:14:27.342Z',
  total: 2,
  bySource: [
    { sourceId: 'news-notice', sourceName: '新闻网·公告', count: 1 },
    { sourceId: 'jwc-important', sourceName: '教务处·重要公告', count: 1 },
  ],
  units: [
    { id: '教务处', name: '教务处', sources: ['教务处·重要公告'], count: 1 },
    { id: '新闻网', name: '新闻网', sources: ['新闻网·公告'], count: 1 },
    { id: '研究生院', name: '研究生院', sources: [], count: 0 },
  ],
  sourceCatalog: [
    { id: 'news-notice', name: '新闻网·公告', url: 'https://example.edu.cn/', unit: '新闻网' },
    { id: 'gr-notice', name: '研究生院·通知', url: 'https://example.edu.cn/gr', unit: '研究生院' },
  ],
  sourceChecks: {
    'news-notice': {
      name: '新闻网·公告',
      checkedAt: '2026-12-10T20:11:52.000Z',
      lastSuccessAt: '2026-12-10T06:17:00.000Z',
      outcome: 'network',
      status: null,
      items: 0,
    },
  },
  items: [
    item(),
    item({
      id: 'old',
      sourceId: 'jwc-important',
      sourceName: '教务处·重要公告',
      title: '历史归档通知',
      url: 'https://example.edu.cn/old',
      date: '2024-05-16',
      unit: '教务处',
      deadline: '2024-05-20',
    }),
  ],
});

test('merge-school-site：新增条目并入，旧归档不丢，checks 取较新成功时间', () => {
  const incoming = {
    items: [
      item({ firstSeenAt: '2026-12-11T01:00:00.000Z', tier: 'digest' }),
      item({
        id: 'new',
        title: '成电讲坛 | 著名作家马伯庸：四个历史故事和我们的未来',
        url: 'https://example.edu.cn/new',
        date: '2026-12-11',
        firstSeenAt: '2026-12-11T06:25:00.000Z',
      }),
      item({ id: 'other', school: 'scu', title: '别校通知' }),
    ],
  };
  const checks = {
    'news-notice': {
      name: '新闻网·公告',
      checkedAt: '2026-12-11T09:12:49.000Z',
      lastSuccessAt: '2026-12-11T09:12:49.000Z',
      outcome: 'ok',
      status: 200,
      items: 4,
    },
  };
  const { data, summary } = mergeSchoolData(base(), incoming, checks, new Date('2026-12-11T09:13:00.000Z'));

  assert.equal(data.total, 3);
  assert.deepEqual(summary.addedIds, ['new']);
  assert.ok(data.items.some((entry: any) => entry.id === 'old'));
  assert.equal(data.items.find((entry: any) => entry.id === 'a').firstSeenAt, '2026-12-09T01:00:00.000Z');
  assert.equal(data.items.find((entry: any) => entry.id === 'a').tier, 'digest');
  assert.equal(data.sourceChecks['news-notice'].outcome, 'ok');
  assert.equal(data.sourceChecks['news-notice'].lastSuccessAt, '2026-12-11T09:12:49.000Z');
  assert.equal(data.generatedAt, '2026-12-11T09:13:00.000Z');
  assert.ok(data.units.some((unit: any) => unit.name === '研究生院' && unit.count === 0));
  assert.match(renderSchoolFeed(data), /马伯庸/);
});

test('merge-school-site：跨栏目双胞胎不重复入档，只合并 alsoIn', () => {
  const incoming = {
    items: [
      item({
        id: 'twin',
        sourceId: 'news-academic',
        sourceName: '新闻网·学术',
        title: '校园安全检查（2026）',
        firstSeenAt: '2026-12-08T01:00:00.000Z',
        unit: '新闻网',
      }),
    ],
  };
  const { data, summary } = mergeSchoolData(base(), incoming, {}, new Date('2026-12-11T09:13:00.000Z'));

  assert.equal(data.total, 2);
  assert.deepEqual(summary.addedIds, []);
  assert.deepEqual(data.items.find((entry: any) => entry.id === 'a').alsoIn, ['新闻网·学术']);
  assert.equal(data.items.find((entry: any) => entry.id === 'a').firstSeenAt, '2026-12-08T01:00:00.000Z');
});

test('merge-school-site：无实质变化时保留 generatedAt', () => {
  const original = base();
  const { data, summary } = mergeSchoolData(original, { items: original.items }, original.sourceChecks, new Date('2026-12-11T09:13:00.000Z'));
  assert.equal(summary.changed, false);
  assert.equal(data.generatedAt, original.generatedAt);
});

test('merge-school-site：标识码别名条目并入短 id 归档并改写 school', () => {
  const emptyBase = {
    school: 'ahu', name: '安徽大学', province: '安徽省', city: '合肥市',
    generatedAt: '1970-01-01T00:00:00.000Z', total: 0,
    bySource: [], units: [], sourceCatalog: [], sourceChecks: {}, items: [],
  };
  const incoming = {
    items: [
      item({ id: 'cs1', school: '4134010357', sourceId: 'cs-jx-tzgg', sourceName: '计算机科学与技术学院·教学通知', unit: undefined }),
      item({ id: 'other', school: 'scu', title: '别校通知' }),
    ],
  };
  const { data, summary } = mergeSchoolData(emptyBase, incoming, {}, new Date('2026-12-14T03:00:00.000Z'), { aliases: ['4134010357'] });
  assert.equal(data.total, 1);
  assert.deepEqual(summary.addedIds, ['cs1']);
  assert.equal(data.items[0].school, 'ahu');
  assert.equal(data.items[0].unit, '计算机科学与技术学院');
  assert.equal(data.generatedAt, '2026-12-14T03:00:00.000Z');
});

test('merge-school-site：sourceCatalog 两侧 union，空目录能被后生成的补上', () => {
  const original = base();
  original.sourceCatalog = [];
  const incoming = {
    items: original.items,
    sourceCatalog: [{ id: 'news-notice', name: '新闻网·公告', url: 'https://example.edu.cn/', unit: '新闻网' }],
  };
  const { data } = mergeSchoolData(original, incoming, original.sourceChecks, new Date('2026-12-11T09:13:00.000Z'));
  assert.deepEqual(data.sourceCatalog.map((s: any) => s.id), ['news-notice']);
});
