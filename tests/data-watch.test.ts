import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFreshness } from '../tools/data-watch.ts';

const now = new Date('2026-11-01T12:00:00Z');

test('线上数据 6 小时内更新为正常，超过阈值报警', () => {
  assert.equal(evaluateFreshness({ generatedAt: '2026-11-01T06:01:00Z', total: 400 }, now).ok, true);
  const stale = evaluateFreshness({ generatedAt: '2026-11-01T05:59:00Z', total: 400 }, now);
  assert.equal(stale.ok, false);
  assert.match(stale.problem ?? '', /未更新/);
});

test('损坏、空归档和未来时间不能伪装成正常数据', () => {
  assert.equal(evaluateFreshness({ generatedAt: 'broken', total: 400 }, now).ok, false);
  assert.equal(evaluateFreshness({ generatedAt: '2026-11-01T11:00:00Z', total: 0 }, now).ok, false);
  assert.equal(evaluateFreshness({ generatedAt: '2026-11-01T12:11:00Z', total: 400 }, now).ok, false);
});
