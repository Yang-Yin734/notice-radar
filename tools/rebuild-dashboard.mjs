#!/usr/bin/env node
// 把若干学校的单校归档合并进公开站 dashboard-data.json（全站汇总）。
//
// 背景：整站 dashboard 原本只由 GitHub Actions poll 重建，但 schedule 被
// GitHub 严重限流（设 */10 实际每天 1-2 次），全站汇总长期滞后；而且节点
// 独有数据（电子科大学院、华东师大/安徽大学浏览器源）Actions 根本抓不到。
// 广州节点每 5 分钟发布时，用站点现有 dashboard 为基线，把节点抓到的每所
// 学校的条目替换为刚 union 合并的单校归档，其余学校原样保留。
// Actions 整站同步时同理（tools/preserve-site-schools.mjs），保证节点先
// 发布的数据不会被整站同步盖回旧归档。
//
// 用法：node tools/rebuild-dashboard.mjs --dashboard=<site>/dashboard-data.json \
//         --school=<merged 校1.json> [--school=<merged 校2.json> ...] \
//         --out=<tmp dashboard-data.json>
// 输出一行 JSON：{changed,total,schools:{<id>:条数}}；changed 看条目集合，
// 另加心跳：条目没变但 generatedAt 超过 1 小时也算 changed 并刷新时间戳。
// 否则周末/假期全校无新通知时 generatedAt 会停在最后一条新通知的时刻，
// data-watch 按 6 小时新鲜度判滞后误报（2026-12-20 实测：抓取发布都正常，
// generatedAt 停在 00:36 超 15 小时）。心跳上限每小时一个提交，可接受。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collapseDuplicateNotices } from '../src/core/normalize.ts';

export function rebuildDashboard(dash, schoolDatas, now = new Date()) {
  if (!Array.isArray(dash.items)) throw new Error('dashboard items 不是数组，拒绝重建');
  const freshBySchool = new Map();
  for (const school of schoolDatas) {
    if (!school?.school || !Array.isArray(school.items)) {
      throw new Error('school 不是单校 JSON（缺 school/items），拒绝重建');
    }
    // dashboard 条目不带 unit 字段（那是单校文件的），替换时剥掉保持格式一致
    freshBySchool.set(school.school, collapseDuplicateNotices(school.items.map(({ unit, ...rest }) => rest)));
  }
  // 只增不减护栏：每所被替换学校的条目不得比基线已有该校条目少——
  // 合并端已保证只增，这里再兜一层，宁可报错也不让汇总回退。
  const fixedBase = collapseDuplicateNotices(dash.items);
  for (const [schoolId, fresh] of freshBySchool) {
    const baseCount = fixedBase.filter((i) => i.school === schoolId).length;
    if (fresh.length < baseCount) {
      throw new Error(`${schoolId} 条目 ${fresh.length} < 基线 ${baseCount}，拒绝回退`);
    }
  }
  const freshIds = new Set([...freshBySchool.values()].flat().map((i) => i.id));
  // 基线里保留：非被替换学校、且 id 不在新条目里的。同 id 但 school 写法不同
  // （标识码 vs 短 id）的旧条目会被新条目顶掉，不会一件事在汇总里出现两次。
  const others = fixedBase.filter((i) => !freshBySchool.has(i.school) && !freshIds.has(i.id));
  const items = [...others, ...[...freshBySchool.values()].flat()].sort((a, b) => {
    const d = String(b.date || '').localeCompare(String(a.date || ''));
    if (d) return d;
    return String(b.firstSeenAt || '').localeCompare(String(a.firstSeenAt || ''));
  });
  const bySourceMap = new Map();
  for (const i of items) {
    const cur = bySourceMap.get(i.sourceId) || { sourceId: i.sourceId, sourceName: i.sourceName, count: 0 };
    cur.count += 1;
    bySourceMap.set(i.sourceId, cur);
  }
  const bySource = [...bySourceMap.values()].sort((a, b) => b.count - a.count);
  const itemsChanged = JSON.stringify(items) !== JSON.stringify(dash.items)
    || JSON.stringify(bySource) !== JSON.stringify(dash.bySource)
    || dash.total !== items.length;
  const stamp = Date.parse(dash.generatedAt);
  const heartbeatDue = !Number.isFinite(stamp) || now.getTime() - stamp >= 60 * 60_000;
  const changed = itemsChanged || heartbeatDue;
  const out = {
    generatedAt: changed ? now.toISOString() : dash.generatedAt,
    total: items.length,
    bySource,
    items,
  };
  const schools = Object.fromEntries([...freshBySchool].map(([id, fresh]) => [id, fresh.length]));
  return { data: out, summary: { changed, total: items.length, schools, uestc: schools.uestc ?? 0 } };
}

function main() {
  const args = { school: [] };
  for (const a of process.argv.slice(2)) {
    const i = a.indexOf('=');
    if (i < 0) { console.error(`参数缺少 =：${a}`); process.exit(2); }
    const key = a.slice(0, i).replace(/^--/, '');
    const value = a.slice(i + 1);
    if (key === 'school') args.school.push(value);
    else args[key] = value;
  }
  for (const k of ['dashboard', 'out']) {
    if (!args[k]) { console.error(`缺少 --${k}=`); process.exit(2); }
  }
  if (!args.school.length) { console.error('缺少 --school='); process.exit(2); }
  const dash = JSON.parse(fs.readFileSync(args.dashboard, 'utf8'));
  const schoolDatas = args.school.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
  const { data, summary } = rebuildDashboard(dash, schoolDatas);
  fs.writeFileSync(args.out, JSON.stringify(data, null, 1) + '\n');
  console.log(JSON.stringify(summary));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`✗ ${error?.message ?? error}`);
    process.exit(1);
  }
}
