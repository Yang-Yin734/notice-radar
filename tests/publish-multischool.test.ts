import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error 工具脚本是 .mjs，没有类型声明；运行时由 Node 直接加载。
import { rebuildDashboard } from '../tools/rebuild-dashboard.mjs';
// @ts-expect-error 同上。
import { patchSchoolIndex } from '../tools/patch-school-index.mjs';
// @ts-expect-error 同上。
import { preserveSiteSchools } from '../tools/preserve-site-schools.mjs';

const item = (over: Record<string, unknown> = {}) => ({
  id: 'a',
  sourceId: 'news-notice',
  sourceName: '新闻网·公告',
  school: 'uestc',
  title: '关于开展校园安全检查工作的通知',
  url: 'https://example.edu.cn/a',
  date: '2026-12-09',
  alsoIn: [],
  firstSeenAt: '2026-12-09T01:00:00.000Z',
  ...over,
});

const schoolData = (school: string, items: unknown[]) => ({
  school,
  name: school,
  province: '',
  city: '',
  generatedAt: '2026-12-14T00:00:00.000Z',
  total: items.length,
  bySource: [],
  units: [{ id: '新闻网', name: '新闻网', sources: ['新闻网·公告'], count: items.length }],
  sourceCatalog: [],
  sourceChecks: {},
  items: items.map((i: any) => ({ ...i, unit: '新闻网' })),
});

test('rebuild-dashboard：多校切片替换，别校原样保留，同 id 别名旧条目被顶掉', () => {
  const dash = {
    generatedAt: '2026-12-14T00:00:00.000Z',
    total: 3,
    bySource: [],
    items: [
      item(),
      item({ id: 'ahu1', school: '4134010357', title: '安徽大学学院通知' }),
      item({ id: 'scu1', school: 'scu', title: '川大通知' }),
    ],
  };
  const { data, summary } = rebuildDashboard(dash, [
    schoolData('uestc', [item(), item({ id: 'u2', title: '电子科大新通知', date: '2026-12-13' })]),
    schoolData('ahu', [item({ id: 'ahu1', school: 'ahu', title: '安徽大学学院通知' })]),
  ]);
  assert.equal(summary.changed, true);
  assert.equal(data.total, 4);
  assert.deepEqual(summary.schools, { uestc: 2, ahu: 1 });
  assert.ok(data.items.some((i: any) => i.id === 'scu1'));
  assert.equal(data.items.filter((i: any) => i.id === 'ahu1').length, 1);
  assert.equal(data.items.find((i: any) => i.id === 'ahu1').school, 'ahu');
  assert.ok(data.items.every((i: any) => !('unit' in i)));
});

test('rebuild-dashboard：任一校条目少于基线切片时拒绝回退', () => {
  const dash = {
    generatedAt: '2026-12-14T00:00:00.000Z',
    total: 2,
    bySource: [],
    items: [item(), item({ id: 'b', title: '另一条' })],
  };
  assert.throws(() => rebuildDashboard(dash, [schoolData('uestc', [item()])]), /拒绝回退/);
});

test('rebuild-dashboard：条目没变且 generatedAt 新鲜时不刷新时间戳', () => {
  const dash = {
    generatedAt: '2026-12-20T00:36:02.670Z',
    total: 1,
    bySource: [{ sourceId: 'news-notice', sourceName: '新闻网·公告', count: 1 }],
    items: [item()],
  };
  const { data, summary } = rebuildDashboard(
    dash,
    [schoolData('uestc', [item()])],
    new Date('2026-12-20T01:00:00.000Z'),
  );
  assert.equal(summary.changed, false);
  assert.equal(data.generatedAt, '2026-12-20T00:36:02.670Z');
});

test('rebuild-dashboard：条目没变但 generatedAt 超过 1 小时刷心跳（防周末无新通知误报滞后）', () => {
  const dash = {
    generatedAt: '2026-12-19T16:36:02.670Z',
    total: 1,
    bySource: [{ sourceId: 'news-notice', sourceName: '新闻网·公告', count: 1 }],
    items: [item()],
  };
  const { data, summary } = rebuildDashboard(
    dash,
    [schoolData('uestc', [item()])],
    new Date('2026-12-20T07:30:00.000Z'),
  );
  assert.equal(summary.changed, true);
  assert.equal(data.generatedAt, '2026-12-20T07:30:00.000Z');
  assert.equal(data.total, 1);
  assert.deepEqual(data.items, dash.items);
});

test('patch-school-index：pending 学校刷成 active，counts 重算，别校不动', () => {
  const index = {
    generatedAt: '2026-12-14T00:00:00.000Z',
    counts: { total: 2, active: 1, pending: 1 },
    schools: [
      { id: 'uestc', name: '电子科技大学', status: 'active', file: 'uestc.json', units: [], total: 5 },
      { id: 'ahu', name: '安徽大学', code: '4134010357', status: 'pending' },
    ],
  };
  const { data, summary } = patchSchoolIndex(index, [
    schoolData('ahu', [item({ id: 'ahu1', school: 'ahu' })]),
    schoolData('nope', []),
  ]);
  assert.equal(summary.changed, true);
  assert.deepEqual(summary.patched, ['ahu']);
  assert.deepEqual(summary.missing, ['nope']);
  const ahu = data.schools.find((s: any) => s.id === 'ahu');
  assert.equal(ahu.status, 'active');
  assert.equal(ahu.file, 'ahu.json');
  assert.equal(ahu.total, 1);
  assert.deepEqual(data.counts, { total: 2, active: 2, pending: 0 });
  assert.equal(data.schools.find((s: any) => s.id === 'uestc').total, 5);
});

test('preserve-site-schools：整站同步不盖掉节点先发布的数据，生成物缺失的学校恢复', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preserve-site-'));
  const keep = path.join(root, 'keep');
  const site = path.join(root, 'site');
  fs.mkdirSync(path.join(keep, 'schools'), { recursive: true });
  fs.mkdirSync(path.join(keep, 'feeds'), { recursive: true });
  fs.mkdirSync(path.join(site, 'data', 'schools'), { recursive: true });
  fs.mkdirSync(path.join(site, 'feeds'), { recursive: true });

  // 站点旧归档：ecnu 有学院条目（节点发的），ahu 只有节点发过
  const ecnuKeep = schoolData('ecnu', [
    item({ id: 'e1', school: 'ecnu', title: '华东师大校级通知' }),
    item({ id: 'e2', school: 'ecnu', title: '华东师大数学学院通知', sourceName: '数学科学学院·通知公告' }),
  ]);
  const ahuKeep = schoolData('ahu', [item({ id: 'ahu1', school: 'ahu', title: '安徽大学学院通知' })]);
  fs.writeFileSync(path.join(keep, 'schools', 'ecnu.json'), JSON.stringify(ecnuKeep));
  fs.writeFileSync(path.join(keep, 'schools', 'ahu.json'), JSON.stringify(ahuKeep));

  // 本轮生成物：ecnu 只有校级 1 条，ahu 没有；dashboard/index 也是生成物口径
  fs.writeFileSync(
    path.join(site, 'data', 'schools', 'ecnu.json'),
    JSON.stringify(schoolData('ecnu', [item({ id: 'e1', school: 'ecnu', title: '华东师大校级通知' })])),
  );
  fs.writeFileSync(path.join(site, 'dashboard-data.json'), JSON.stringify({
    generatedAt: '2026-12-14T00:00:00.000Z',
    total: 1,
    bySource: [{ sourceId: 'news-notice', sourceName: '新闻网·公告', count: 1 }],
    items: [item({ id: 'e1', school: 'ecnu', title: '华东师大校级通知' })],
  }));
  fs.writeFileSync(path.join(site, 'data', 'schools', 'index.json'), JSON.stringify({
    generatedAt: '2026-12-14T00:00:00.000Z',
    counts: { total: 2, active: 1, pending: 1 },
    schools: [
      { id: 'ecnu', name: '华东师范大学', code: '4131010269', status: 'active', file: 'ecnu.json', units: [], total: 1 },
      { id: 'ahu', name: '安徽大学', code: '4134010357', status: 'pending' },
    ],
  }));

  const summary = preserveSiteSchools(keep, site, new Date('2026-12-14T03:00:00.000Z'));
  assert.deepEqual(summary.ahead.sort(), ['ahu', 'ecnu']);

  const ecnu = JSON.parse(fs.readFileSync(path.join(site, 'data', 'schools', 'ecnu.json'), 'utf8'));
  assert.equal(ecnu.total, 2);
  const ahu = JSON.parse(fs.readFileSync(path.join(site, 'data', 'schools', 'ahu.json'), 'utf8'));
  assert.equal(ahu.total, 1);
  assert.ok(fs.existsSync(path.join(site, 'feeds', 'ahu.xml')));

  const dash = JSON.parse(fs.readFileSync(path.join(site, 'dashboard-data.json'), 'utf8'));
  assert.equal(dash.total, 3);
  const index = JSON.parse(fs.readFileSync(path.join(site, 'data', 'schools', 'index.json'), 'utf8'));
  assert.equal(index.schools.find((s: any) => s.id === 'ahu').status, 'active');
  assert.equal(index.schools.find((s: any) => s.id === 'ecnu').total, 2);
  assert.deepEqual(index.counts, { total: 2, active: 2, pending: 0 });

  fs.rmSync(root, { recursive: true, force: true });
});
