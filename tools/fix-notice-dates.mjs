#!/usr/bin/env node
// 存量公告日期清理：纠正错年日期、剥标题日期块、补可补的缺失日期、折叠重复版本。
//
// 用法：node tools/fix-notice-dates.mjs <history.json|dashboard-data.json|单校.json> [--write]
// 不加 --write 只报告不写文件。id 一律不变（微信水位线/已读/收藏按 id 记账）。
//
// 背景（2026-12-15）：列表页「12.29 2025」月日年份分块被旧解析丢年份补当前年，
// 去年公告变成今年「未来公告」；另有 27.6% 条目无发布日期。抓取/合并层已自愈
// （parseDateLoose + fixNoticeDate + collapseDuplicateNotices），本工具用于
// 一次性量化与清理节点归档/公开数据，跑完后日常链路会持续收敛。
import fs from 'node:fs';
import { collapseDuplicateNotices, fixNoticeDate } from '../src/core/normalize.ts';

const file = process.argv[2];
const write = process.argv.includes('--write');
if (!file) {
  console.error('用法：node tools/fix-notice-dates.mjs <json文件> [--write]');
  process.exit(2);
}

const data = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!Array.isArray(data.items)) {
  console.error('文件里没有 items 数组，不是归档/汇总/单校数据');
  process.exit(2);
}

const before = data.items;
let dateFixed = 0;
let dateFilled = 0;
let titleStripped = 0;
let dateNulled = 0;
for (const item of before) {
  const fixed = fixNoticeDate(item);
  if (fixed.title !== item.title) titleStripped++;
  if (item.date && fixed.date && fixed.date !== item.date) dateFixed++;
  if (!item.date && fixed.date) dateFilled++;
  if (item.date && !fixed.date) dateNulled++;
}
const after = collapseDuplicateNotices(before);
const stillNull = after.filter((i) => !i.date).length;
const future = after.filter((i) => i.date && i.firstSeenAt && i.date > i.firstSeenAt.slice(0, 10)).length;

console.log(JSON.stringify({
  file,
  totalBefore: before.length,
  totalAfter: after.length,
  duplicatesCollapsed: before.length - after.length,
  dateFixed,
  dateFilled,
  titleStripped,
  dateNulledSuspect: dateNulled,
  stillNoDate: stillNull,
  stillFutureVsFirstSeen: future,
  written: write,
}, null, 2));

if (write) {
  data.items = after;
  if (typeof data.total === 'number') data.total = after.length;
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 1)}\n`);
  fs.renameSync(tmp, file);
}
