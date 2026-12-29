// 一次性回填：给历史归档里「发布日期未知」的通知从详情页补齐发布日期。
//
// 用法：
//   node tools/backfill-dates.mjs --limit=20          # 先看命中率（预览，不写回）
//   node tools/backfill-dates.mjs --write             # 全量写回 data/history.json
//   node tools/backfill-dates.mjs --concurrency=6 --timeout=12000 --write
import { loadHistory, saveHistory } from '../src/core/history.ts';
import { withPublishDates } from '../src/core/detail.ts';

const argv = process.argv.slice(2);
const WRITE = argv.includes('--write');
const valOf = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const LIMIT = Number(valOf('limit', '0')) || 0;
const CONCURRENCY = Math.max(1, Number(valOf('concurrency', '5')) || 5);
const TIMEOUT = Math.max(1000, Number(valOf('timeout', '12000')) || 12000);
const FILE = valOf('file', 'data/history.json');

const history = loadHistory(FILE);
const all = history.items;
const todo = all.filter((n) => !n.date && /^https?:\/\//i.test(n.url));
console.log(`归档 ${all.length} 条；其中发布日期未知且含有效链接 ${todo.length} 条`);

const batch = LIMIT > 0 ? todo.slice(0, LIMIT) : todo;
if (batch.length === 0) process.exit(0);

const filled = await withPublishDates(batch, {
  limit: batch.length,
  concurrency: CONCURRENCY,
  timeoutMs: TIMEOUT,
});
const hits = filled.filter((n) => n.date);
for (const n of hits) {
  console.log(`✓ ${n.date}  [${n.school || 'default'}/${n.sourceId}] ${n.title.slice(0, 40)}`);
}

const rate = ((hits.length / batch.length) * 100).toFixed(1);
console.log(`命中 ${hits.length}/${batch.length}（${rate}%）`);

if (!WRITE) {
  console.log(`（预览模式：加 --write 才写回 ${FILE}）`);
  process.exit(0);
}

const byId = new Map(hits.map((n) => [n.id, n.date]));
history.items = all.map((n) => {
  if (!byId.has(n.id)) return n;
  const next = { ...n, date: byId.get(n.id) };
  if ('dateSuspect' in next) delete next.dateSuspect;
  return next;
});
saveHistory(history, FILE);
console.log(`已写回 ${FILE}（更新 ${hits.length} 条，剩余未知 ${todo.length - hits.length} 条）`);
