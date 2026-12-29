import assert from 'node:assert/strict';
import test from 'node:test';
import { sliceHotHistory } from '../src/core/history.ts';

test('sliceHotHistory：保留近 90 天热数据并保证每所学校至少保留最新 15 条', () => {
  const now = new Date('2026-12-28T12:00:00+08:00');
  const items = [
    // 学校 A：20 条较旧数据（2026-01），应保留最新 15 条
    ...Array.from({ length: 20 }, (_, i) => ({
      id: `a-${i}`,
      school: 'schoolA',
      date: `2026-01-${String(i + 1).padStart(2, '0')}`,
      firstSeenAt: `2026-01-${String(i + 1).padStart(2, '0')}T08:00:00Z`,
    })),
    // 学校 B：2 条近期数据（2026-12）
    { id: 'b-1', school: 'schoolB', date: '2026-12-20', firstSeenAt: '2026-12-20T08:00:00Z' },
    { id: 'b-2', school: 'schoolB', date: '2026-12-25', firstSeenAt: '2026-12-25T08:00:00Z' },
  ];

  const sliced = sliceHotHistory(items, { days: 90, perSchoolFloor: 15, now });
  const aItems = sliced.filter((x) => x.school === 'schoolA');
  const bItems = sliced.filter((x) => x.school === 'schoolB');

  assert.equal(aItems.length, 15);
  assert.equal(aItems[0].id, 'a-5');
  assert.equal(aItems[14].id, 'a-19');
  assert.equal(bItems.length, 2);
});
