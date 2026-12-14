#!/usr/bin/env node
// Actions 整站同步时，保住公开站上已有的单校归档（只增不减）。
//
// 背景：poll.yml 同步公开站是「清掉站点根目录 → 拷入 docs/ 产物」。docs 产物
// 只含 Actions 自己抓到的数据，广州节点独有数据（电子科大学院、华东师大/
// 安徽大学浏览器源）不在里面——不做保留的话，每轮整站同步都会把节点刚发布
// 的学院条目盖回旧归档、把节点先发布的学校文件直接删掉。
//
// 做法：同步前把站点 data/schools/*.json 与 feeds/*.xml 拷到 keep 目录，
// 拷入 docs 后跑本脚本：每所学校把站点旧归档与本轮生成物 union 合并
// （tools/merge-school-site.mjs），生成物里没有的学校原样恢复；合并后比
// 生成物多的学校，再把 dashboard-data.json 与 data/schools/index.json
// 对应部分刷成合并结果。校验不过直接报错，绝不拿坏数据覆盖公开站。
//
// 用法：node tools/preserve-site-schools.mjs --keep-dir=<同步前拷出的目录> \
//         --site-dir=<已拷入 docs 的站点 checkout>
// keep-dir 结构：schools/<id>.json、feeds/<id>.xml（与站点 data/、feeds/ 对应）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeSchoolData, renderSchoolFeed } from './merge-school-site.mjs';
import { rebuildDashboard } from './rebuild-dashboard.mjs';
import { patchSchoolIndex } from './patch-school-index.mjs';

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 1)}\n`);
}

export function preserveSiteSchools(keepDir, siteDir, now = new Date()) {
  const keepSchoolsDir = path.join(keepDir, 'schools');
  const siteSchoolsDir = path.join(siteDir, 'data', 'schools');
  const siteFeedsDir = path.join(siteDir, 'feeds');
  const indexFile = path.join(siteSchoolsDir, 'index.json');
  const index = fs.existsSync(indexFile) ? readJson(indexFile) : null;
  const codeById = new Map((index?.schools ?? []).filter((s) => s.code).map((s) => [s.id, s.code]));

  const preserved = [];
  const aheadOfGenerated = [];
  const keepFiles = fs.existsSync(keepSchoolsDir)
    ? fs.readdirSync(keepSchoolsDir).filter((f) => f.endsWith('.json') && f !== 'index.json').sort()
    : [];
  for (const file of keepFiles) {
    const id = file.slice(0, -'.json'.length);
    const keepData = readJson(path.join(keepSchoolsDir, file));
    if (keepData.school !== id || !Array.isArray(keepData.items)) {
      throw new Error(`站点旧归档 ${file} 的 school/items 不对，中止同步`);
    }
    const generatedFile = path.join(siteSchoolsDir, file);
    const generated = fs.existsSync(generatedFile) ? readJson(generatedFile) : null;
    const aliases = codeById.has(id) && codeById.get(id) !== id ? [codeById.get(id)] : [];
    let merged = mergeSchoolData(keepData, generated ?? keepData, {}, now, { aliases }).data;
    if (generated && merged.total < generated.items.length) {
      // 生成物里有大量与旧归档同事件的双胞胎时，以旧归档为基线的合并条数
      // 可能少于生成物；换方向合并（以生成物为基线）保证不低于任一侧。
      merged = mergeSchoolData(generated, keepData, {}, now, { aliases }).data;
    }
    if (merged.total < keepData.items.length) {
      throw new Error(`${id} 合并后 ${merged.total} < 站点旧归档 ${keepData.items.length}，中止同步`);
    }
    writeJson(generatedFile, merged);
    fs.mkdirSync(siteFeedsDir, { recursive: true });
    fs.writeFileSync(path.join(siteFeedsDir, `${id}.xml`), renderSchoolFeed(merged));
    preserved.push({ id, total: merged.total, generatedTotal: generated?.items.length ?? 0 });
    if (!generated || merged.total !== generated.items.length) aheadOfGenerated.push(merged);
  }

  let dashboardChanged = false;
  let indexChanged = false;
  if (aheadOfGenerated.length) {
    const dashboardFile = path.join(siteDir, 'dashboard-data.json');
    if (fs.existsSync(dashboardFile)) {
      const { data, summary } = rebuildDashboard(readJson(dashboardFile), aheadOfGenerated);
      if (summary.changed) {
        writeJson(dashboardFile, data);
        dashboardChanged = true;
      }
    }
    if (index) {
      const { data, summary } = patchSchoolIndex(index, aheadOfGenerated);
      if (summary.changed) {
        writeJson(indexFile, data);
        indexChanged = true;
      }
    }
  }
  return { preserved, ahead: aheadOfGenerated.map((d) => d.school), dashboardChanged, indexChanged };
}

function main() {
  const args = Object.fromEntries(
    process.argv.slice(2).map((a) => {
      const i = a.indexOf('=');
      if (i < 0) throw new Error(`参数缺少 =：${a}`);
      return [a.slice(0, i).replace(/^--/, ''), a.slice(i + 1)];
    }),
  );
  for (const k of ['keep-dir', 'site-dir']) {
    if (!args[k]) throw new Error(`缺少 --${k}=`);
  }
  const summary = preserveSiteSchools(args['keep-dir'], args['site-dir']);
  const ahead = summary.preserved.filter((p) => summary.ahead.includes(p.id));
  for (const p of ahead) {
    console.log(`▸ 保留节点/旧归档数据：${p.id} 合并后 ${p.total} 条（本轮生成 ${p.generatedTotal} 条）`);
  }
  console.log(JSON.stringify({
    preserved: summary.preserved.length,
    ahead: summary.ahead,
    dashboardChanged: summary.dashboardChanged,
    indexChanged: summary.indexChanged,
  }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`✗ ${error?.message ?? error}`);
    process.exit(1);
  }
}
