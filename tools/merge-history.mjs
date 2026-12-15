#!/usr/bin/env node
// 把分片抓取的 history 合并进主 history（节点全量抓取用，见 deploy/poll-all.sh）。
// 为什么分片：1248 份配置逐份串行跑，一轮要几十分钟（Actions 就是这么被
// 30 分钟 job 上限取消的，整站同步永远轮不到，选校目录停在旧数据）。
// 分片并行时每片用自己的 state/history 避免并发写同一文件，跑完再在这里
// union 合并（appendHistory 按学校+id 去重、按校保底裁剪），原子写回主文件。
// 用法：node tools/merge-history.mjs --into=<主history.json> <分片history.json>...
import fs from 'node:fs';
import path from 'node:path';
import { appendHistory, loadHistory, saveHistory } from '../src/core/history.ts';

const args = process.argv.slice(2);
const into = args.find((a) => a.startsWith('--into='))?.slice('--into='.length);
const shards = args.filter((a) => !a.startsWith('--'));
if (!into || !shards.length) {
  console.error('用法：node tools/merge-history.mjs --into=<主history.json> <分片history.json>...');
  process.exit(2);
}
const main = loadHistory(into);
let added = 0;
const schools = new Set(main.items.map((i) => i.school));
for (const file of shards) {
  if (!fs.existsSync(file)) continue;
  const shard = loadHistory(file);
  const r = appendHistory(main, shard.items);
  added += r.added;
  for (const i of shard.items) schools.add(i.school);
}
const tmp = `${into}.tmp-${process.pid}`;
saveHistory(main, tmp);
fs.renameSync(tmp, into);
console.log(`▸ 合并分片归档：新增 ${added} 条，主归档共 ${main.items.length} 条 / ${schools.size} 所学校`);
