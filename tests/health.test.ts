import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_THRESHOLD, emptyHealth, loadHealth, saveHealth, updateHealth } from '../tools/health.ts';

/** 故障判定：偶发网络抖动不该让 CI 变红，连续失败才报。
 *  阈值 10 是按实测成功率校准的：单轮全失败约 70%，连续 3 次是 34% 的常见事件，
 *  连续 10 次才约 2.8%，够得上"真故障"的信号。 */

test('health：连续失败达到阈值才判故障，且一个故障期只报一次', () => {
  let state = emptyHealth();

  for (let i = 1; i < DEFAULT_THRESHOLD; i++) {
    const v = updateHealth('fail', state);
    assert.equal(v.fail, false, `第 ${i} 次失败只记 warning`);
    assert.equal(v.level, 'warning');
    state = v.state;
  }

  const atThreshold = updateHealth('fail', state);
  assert.equal(atThreshold.fail, true, `第 ${DEFAULT_THRESHOLD} 次连续失败判为真故障`);
  assert.equal(atThreshold.level, 'error');
  state = atThreshold.state;

  const again = updateHealth('fail', state);
  assert.equal(again.fail, false, '同一个故障期不重复报红（否则每 20 分钟一封邮件）');
  assert.equal(again.state.consecutiveAllFail, DEFAULT_THRESHOLD + 1, '计数继续累加，但不再报红');
});

test('health：成功一次就清零，下一次故障可以重新报', () => {
  let state = emptyHealth();
  for (let i = 0; i < DEFAULT_THRESHOLD; i++) state = updateHealth('fail', state).state;
  assert.equal(state.reported, true);

  const recovered = updateHealth('ok', state);
  assert.equal(recovered.state.consecutiveAllFail, 0);
  assert.equal(recovered.state.reported, false);
  assert.equal(recovered.changed, true, '从故障恢复算状态变化，需要写文件');
  assert.match(recovered.message, /恢复正常/);

  state = recovered.state;
  for (let i = 0; i < DEFAULT_THRESHOLD - 1; i++) state = updateHealth('fail', state).state;
  assert.equal(state.consecutiveAllFail, DEFAULT_THRESHOLD - 1);
  const atThresholdAgain = updateHealth('fail', state);
  assert.equal(atThresholdAgain.fail, true, '恢复后重新计数，到阈值仍会报');
});

test('health：一直正常时不产生状态变化（避免每轮都提交）', () => {
  const verdict = updateHealth('ok', emptyHealth());
  assert.equal(verdict.changed, false);
  assert.equal(verdict.state.consecutiveAllFail, 0);
});

test('health：阈值可配置；读写文件能往返', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notice-radar-health-'));
  const file = path.join(dir, 'health.json');

  const v1 = updateHealth('fail', loadHealth(file), { threshold: 2 });
  assert.equal(v1.fail, false);
  saveHealth(v1.state, file);
  const v2 = updateHealth('fail', loadHealth(file), { threshold: 2 });
  assert.equal(v2.fail, true, '阈值设为 2 时第 2 次就报');
  assert.equal(loadHealth(file).consecutiveAllFail, 1, '文件里存的是写入时的计数');

  fs.rmSync(dir, { recursive: true, force: true });
});
