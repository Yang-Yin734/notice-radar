#!/usr/bin/env node
// 把若干学校的单校归档状态回写进公开站 data/schools/index.json（选校目录）。
//
// 为什么需要：index.json 由 Actions 的 build-schools 按它自己的归档生成，
// 节点独有数据（浏览器源学校）不在里面——安徽大学会被标成 pending、
// 华东师大条数停在 Actions 抓到的那部分。节点发布 / Actions 整站同步时
// 用刚 union 合并的单校归档把对应条目刷成 active + 真实条数，目录才不撒谎。
// 只改传入的学校条目，其余条目与字段原样保留；counts 的 active/pending 重算。
//
// 用法：node tools/patch-school-index.mjs --index=<site>/data/schools/index.json \
//         --school=<merged 校1.json> [--school=...] --out=<tmp index.json>
// 输出一行 JSON：{changed,patched:[id...],missing:[id...]}
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function patchSchoolIndex(index, schoolDatas) {
  if (!Array.isArray(index.schools)) throw new Error('index.schools 不是数组，拒绝回写');
  const schools = index.schools.map((entry) => ({ ...entry }));
  const byId = new Map(schools.map((entry) => [entry.id, entry]));
  const patched = [];
  const missing = [];
  for (const data of schoolDatas) {
    if (!data?.school || !Array.isArray(data.items)) {
      throw new Error('school 不是单校 JSON（缺 school/items），拒绝回写');
    }
    const entry = byId.get(data.school);
    if (!entry) {
      // 目录是教育部官方名单，查不到说明 id 对不上——不 invent 条目，报出来让调用方看见。
      missing.push(data.school);
      continue;
    }
    entry.status = 'active';
    entry.file = `${data.school}.json`;
    entry.units = (data.units ?? []).map((u) => ({ id: u.id, name: u.name, count: u.count }));
    entry.total = data.total ?? data.items.length;
    patched.push(data.school);
  }
  const counts = { ...(index.counts ?? {}) };
  counts.active = schools.filter((s) => s.status === 'active').length;
  counts.pending = schools.length - counts.active;
  counts.total = schools.length;
  const semantic = (o) => {
    const copy = { ...o };
    delete copy.generatedAt;
    return JSON.stringify(copy);
  };
  const next = { ...index, counts, schools };
  const changed = semantic(next) !== semantic(index);
  if (changed) next.generatedAt = new Date().toISOString();
  return { data: next, summary: { changed, patched, missing } };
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
  for (const k of ['index', 'out']) {
    if (!args[k]) { console.error(`缺少 --${k}=`); process.exit(2); }
  }
  if (!args.school.length) { console.error('缺少 --school='); process.exit(2); }
  const index = JSON.parse(fs.readFileSync(args.index, 'utf8'));
  const schoolDatas = args.school.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
  const { data, summary } = patchSchoolIndex(index, schoolDatas);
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
