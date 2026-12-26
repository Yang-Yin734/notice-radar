import assert from 'node:assert/strict';
import test from 'node:test';
import { extractActionCard } from '../src/core/action-card.ts';

test('办事摘要卡：精准识别办事类型、面向对象并忽略普通新闻', () => {
  assert.equal(
    extractActionCard({ title: '我校在全省高校教学交流会上作典型分享', tag: '新闻', sourceName: '新闻网' }),
    null,
  );

  const exam = extractActionCard({
    title: '关于开展 2026 年下半年本科生四六级报名及缴费的通知',
    tag: '考试',
    sourceName: '教务处·通知',
    deadline: '2026-12-30',
  });
  assert.ok(exam);
  assert.equal(exam.actionType, '考试与考核');
  assert.equal(exam.audience, '本科生');
  assert.equal(exam.deadline, '2026-12-30');
  assert.match(exam.hint, /2026-12-30/);

  const scholar = extractActionCard({
    title: '研究生国家奖学金申请评审通知',
    tag: null,
    sourceName: '研究生院',
  });
  assert.ok(scholar);
  assert.equal(scholar.actionType, '资助与评奖');
  assert.equal(scholar.audience, '研究生');
});
