import assert from 'node:assert/strict';
import test from 'node:test';
import { auditSources, renderAuditMarkdown } from '../src/core/source-audit.ts';
import type { RunsState } from '../src/core/runs.ts';

test('源健康巡检：能正确区分 healthy / flaky / broken / stale', () => {
  const now = Date.parse('2026-12-07T04:00:00.000Z');
  const runs: RunsState = {
    version: 1,
    updatedAt: '2026-12-07T04:00:00.000Z',
    checks: {
      'uestc:ok-src': {
        name: '正常源',
        checkedAt: '2026-12-07T03:00:00.000Z',
        lastSuccessAt: '2026-12-07T03:00:00.000Z',
        outcome: 'ok',
        status: 200,
        items: 12,
      },
      'zzu:flaky-src': {
        name: '抖动源',
        checkedAt: '2026-12-07T03:00:00.000Z',
        lastSuccessAt: '2026-12-06T03:00:00.000Z',
        outcome: 'network',
        status: null,
        items: 0,
      },
      'hust:broken-src': {
        name: '失效源',
        checkedAt: '2026-12-07T03:00:00.000Z',
        lastSuccessAt: '2026-11-20T03:00:00.000Z',
        outcome: 'empty',
        status: 200,
        items: 0,
      },
      'pku:stale-src': {
        name: '陈旧源',
        checkedAt: '2026-12-07T03:00:00.000Z',
        lastSuccessAt: '2026-11-25T03:00:00.000Z',
        outcome: 'ok',
        status: 200,
        items: 5,
      },
    },
    sources: {
      'uestc:ok-src': ['ok', 'ok'],
      'zzu:flaky-src': ['ok', 'fail'],
      'hust:broken-src': ['ok', 'fail', 'fail', 'fail'],
      'pku:stale-src': ['ok'],
    },
  };

  const report = auditSources(
    [
      { schoolId: 'uestc', schoolName: '电子科技大学', sourceId: 'ok-src', sourceName: '正常源', url: 'https://a.edu.cn' },
      { schoolId: 'zzu', schoolName: '郑州大学', sourceId: 'flaky-src', sourceName: '抖动源', url: 'https://b.edu.cn' },
      { schoolId: 'hust', schoolName: '华中科技大学', sourceId: 'broken-src', sourceName: '失效源', url: 'https://c.edu.cn' },
      { schoolId: 'pku', schoolName: '北京大学', sourceId: 'stale-src', sourceName: '陈旧源', url: 'https://d.edu.cn' },
    ],
    runs,
    now,
  );

  assert.deepEqual(report.counts, { healthy: 1, flaky: 1, broken: 1, stale: 1 });
  const md = renderAuditMarkdown(report);
  assert.match(md, /❌ broken/);
  assert.match(md, /⚠ flaky/);
  assert.match(md, /⏳ stale/);
});
