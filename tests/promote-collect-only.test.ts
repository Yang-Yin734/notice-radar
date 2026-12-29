import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error -- 纯 ESM 工具脚本无独立 .d.ts
import { evaluateCollectOnlySources, renderPromoteMarkdown } from '../tools/promote-collect-only.mjs';

interface EvaluatedRow {
  schoolId: string;
  sourceId: string;
  reasons: string[];
}

test('promote-collect-only：准确区分达标候选与需观察源', () => {
  const configs = [
    {
      school: 's1',
      name: '示例大学',
      sources: [
        { id: 'jwc', name: '教务处·通知', url: 'https://a.edu.cn/', collectOnly: true },
        { id: 'bid', name: '采购·公告', url: 'https://b.edu.cn/', collectOnly: true },
        { id: 'spa', name: '浏览器·通知', url: 'https://c.edu.cn/', collectOnly: true, requiresBrowser: true },
        { id: 'live', name: '已转正·通知', url: 'https://d.edu.cn/', collectOnly: false },
      ],
    },
    {
      school: 's2',
      name: '测试学院',
      sources: [
        { id: 'low', name: '教务·通知', url: 'https://e.edu.cn/', collectOnly: true },
        { id: 'fail', name: '学工·通知', url: 'https://f.edu.cn/', collectOnly: true },
      ],
    },
  ];
  const historyItems = [
    { school: 's1', sourceId: 'jwc', title: '关于选课的通知' },
    { school: 's1', sourceId: 'jwc', title: '关于考试安排的通知' },
    { school: 's1', sourceId: 'jwc', title: '关于奖学金评选公示' },
    { school: 's1', sourceId: 'bid', title: '设备招标采购公告' },
    { school: 's1', sourceId: 'bid', title: '耗材询价采购公告' },
    { school: 's1', sourceId: 'bid', title: '项目成交公告' },
    { school: 's1', sourceId: 'spa', title: '关于选课的通知' },
    { school: 's1', sourceId: 'spa', title: '关于退课的通知' },
    { school: 's1', sourceId: 'spa', title: '关于补考的通知' },
    { school: 's2', sourceId: 'low', title: '关于放假的通知' },
    { school: 's2', sourceId: 'fail', title: '关于选课的通知' },
    { school: 's2', sourceId: 'fail', title: '关于考试的通知' },
    { school: 's2', sourceId: 'fail', title: '关于评优的通知' },
  ];
  const runs = {
    sources: {
      's1:jwc': ['ok', 'ok'],
      's2:fail': ['fail', 'fail', 'fail'],
    },
    checks: {},
  };

  const result = evaluateCollectOnlySources(configs, historyItems, runs);
  assert.equal(result.total, 5);
  assert.deepEqual(
    result.ready.map((r: EvaluatedRow) => `${r.schoolId}:${r.sourceId}`),
    ['s1:jwc'],
  );
  const watchMap = new Map<string, string>(
    result.watching.map((r: EvaluatedRow) => [`${r.schoolId}:${r.sourceId}`, r.reasons.join(';')]),
  );
  assert.match(watchMap.get('s1:bid') ?? '', /杂项占比过高/);
  assert.match(watchMap.get('s1:spa') ?? '', /需浏览器渲染/);
  assert.match(watchMap.get('s2:low') ?? '', /归档条目不足/);
  assert.match(watchMap.get('s2:fail') ?? '', /连续失败 3 次/);

  const md = renderPromoteMarkdown(result);
  assert.match(md, /达标可转正：\*\*1\*\*/);
  assert.match(md, /示例大学 \(s1\)/);
});
