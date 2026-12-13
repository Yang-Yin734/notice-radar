#!/usr/bin/env node
// 节点发布时顺带重建公开站 dashboard-data.json 的电子科大部分。
//
// 背景：整站 dashboard 原本只由 GitHub Actions poll 重建，但 schedule 被
// GitHub 严重限流（设 */10 实际每天 1-2 次），全站汇总长期滞后。
// 广州节点每 5 分钟发布电子科大数据时，用站点现有 dashboard 为基线，
// 把其中 school=uestc 的条目替换为刚合并的 uestc.json 条目，其余学校
// 原样保留——不丢其他学校数据，也不等 Actions。
//
// 用法：node tools/rebuild-dashboard.mjs --dashboard=<site>/dashboard-data.json \
//         --school=<merged uestc.json> --out=<tmp dashboard-data.json>
// 输出一行 JSON：{changed,total,uestc}；changed 只看条目集合，不看 generatedAt。
import fs from 'node:fs';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const i = a.indexOf('=');
    return i > 0 ? [a.slice(0, i).replace(/^--/, ''), a.slice(i + 1)] : [a.replace(/^--/, ''), 'true'];
  }),
);
for (const k of ['dashboard', 'school', 'out']) {
  if (!args[k]) { console.error(`缺少 --${k}=`); process.exit(2); }
}

const dash = JSON.parse(fs.readFileSync(args.dashboard, 'utf8'));
const school = JSON.parse(fs.readFileSync(args.school, 'utf8'));
if (!Array.isArray(dash.items) || !Array.isArray(school.items)) {
  console.error('dashboard/school items 不是数组，拒绝重建');
  process.exit(1);
}
const schoolId = school.school || 'uestc';
// dashboard 条目不带 unit 字段（那是单校文件的），替换时剥掉保持格式一致
const fresh = school.items.map(({ unit, ...rest }) => rest);
const others = dash.items.filter((i) => i.school !== schoolId);
const items = [...others, ...fresh].sort((a, b) => {
  const d = String(b.date || '').localeCompare(String(a.date || ''));
  if (d) return d;
  return String(b.firstSeenAt || '').localeCompare(String(a.firstSeenAt || ''));
});
// 只增不减护栏：重建后总数不得少于基线里非本校+本校新条目之和（恒等），
// 且本校条目不得比基线已有本校条目少——合并端已保证只增，这里再兜一层。
const baseSchool = dash.items.filter((i) => i.school === schoolId).length;
if (fresh.length < baseSchool) {
  console.error(`本校条目 ${fresh.length} < 基线 ${baseSchool}，拒绝回退`);
  process.exit(1);
}
const bySourceMap = new Map();
for (const i of items) {
  const cur = bySourceMap.get(i.sourceId) || { sourceId: i.sourceId, sourceName: i.sourceName, count: 0 };
  cur.count += 1;
  bySourceMap.set(i.sourceId, cur);
}
const bySource = [...bySourceMap.values()].sort((a, b) => b.count - a.count);
const changed = JSON.stringify(items) !== JSON.stringify(dash.items)
  || JSON.stringify(bySource) !== JSON.stringify(dash.bySource)
  || dash.total !== items.length;
const out = {
  generatedAt: changed ? new Date().toISOString() : dash.generatedAt,
  total: items.length,
  bySource,
  items,
};
fs.writeFileSync(args.out, JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify({ changed, total: items.length, uestc: fresh.length }));
