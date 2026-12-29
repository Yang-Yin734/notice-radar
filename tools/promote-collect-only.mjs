// collectOnly 转正评估与闭环工具（零新增依赖）
//
// 用法：
//   node tools/promote-collect-only.mjs --out=tmp/promote-report.md
//   node tools/promote-collect-only.mjs --school=4133011646 --apply
//   node tools/promote-collect-only.mjs --apply   # 移除所有达标源的 collectOnly: true
//
// 注意：默认只输出评估报告，不会擅自把 1,000 所源全部打开全局邮件/Webhook 推送。
//       App 端推送读取各校独立 JSON（data/schools/<id>.json），不受 collectOnly 影响。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSchoolConfigs } from '../src/core/config.ts';
import { loadRuns, scopedKey } from '../src/core/runs.ts';

const NOISE_RE = /招聘|招标|采购|中标|成交|询价|废标|比选|竞争性磋商/;

/**
 * 纯函数：评估每个 collectOnly 源是否达到转正标准。
 * 标准：
 *   1. 非 requiresBrowser
 *   2. 归档条目 >= minItems（默认 3）
 *   3. 招聘/招标/采购等杂项占比 < maxNoiseRatio（默认 0.2）
 *   4. 最近一次状态不是持续失败（runs.checks 未标记连续异常）
 */
export function evaluateCollectOnlySources(
  configs,
  historyItems,
  runs,
  { minItems = 3, maxNoiseRatio = 0.2 } = {},
) {
  const byKey = new Map();
  for (const item of historyItems ?? []) {
    const k = scopedKey(String(item.school ?? ''), String(item.sourceId ?? item.source ?? ''));
    let arr = byKey.get(k);
    if (!arr) {
      arr = [];
      byKey.set(k, arr);
    }
    arr.push(item);
  }

  const ready = [];
  const watching = [];

  for (const cfg of configs ?? []) {
    for (const src of cfg.sources ?? []) {
      if (src.enabled === false) continue;
      if (!src.collectOnly) continue;

      const key = scopedKey(cfg.school, src.id);
      const items = byKey.get(key) ?? [];
      const noiseCount = items.filter((it) => NOISE_RE.test(String(it.title ?? ''))).length;
      const noiseRatio = items.length > 0 ? noiseCount / items.length : 0;
      const check = runs?.checks?.[key];
      const history = runs?.sources?.[key] ?? [];
      let failStreak = 0;
      for (let i = history.length - 1; i >= 0; i -= 1) {
        if (history[i] === 'fail') failStreak += 1;
        else break;
      }

      const reasons = [];
      if (src.requiresBrowser) reasons.push('需浏览器渲染');
      if (items.length < minItems) reasons.push(`归档条目不足（${items.length}/${minItems}）`);
      if (noiseRatio >= maxNoiseRatio) reasons.push(`杂项占比过高（${(noiseRatio * 100).toFixed(1)}%）`);
      if (failStreak >= 3) reasons.push(`连续失败 ${failStreak} 次`);
      else if (check && check.outcome !== 'ok' && !check.lastSuccessAt && items.length === 0) {
        reasons.push(`最近异常（${check.outcome}）`);
      }

      const row = {
        schoolId: cfg.school,
        schoolName: cfg.name || cfg.school,
        sourceId: src.id,
        sourceName: src.name || src.id,
        url: src.url,
        items: items.length,
        noiseCount,
        noiseRatio,
        failStreak,
        lastOutcome: check?.outcome ?? null,
        reasons,
      };
      if (reasons.length === 0) ready.push(row);
      else watching.push(row);
    }
  }

  ready.sort((a, b) => b.items - a.items || a.schoolId.localeCompare(b.schoolId));
  watching.sort((a, b) => a.reasons.length - b.reasons.length || b.items - a.items || a.schoolId.localeCompare(b.schoolId));
  return { ready, watching, total: ready.length + watching.length };
}

export function renderPromoteMarkdown(result) {
  const lines = [
    '## collectOnly 转正评估报告',
    '',
    `- 总 ` + '`collectOnly: true`' + ` 源数：**${result.total}**`,
    `- 达标可转正：**${result.ready.length}** 个（非浏览器渲染 · 归档 >= 3 条 · 杂项 < 20% · 无连续失败）`,
    `- 继续观察：**${result.watching.length}** 个`,
    '',
    '> 提示：默认仅输出报告，不会自动打开全局邮件/Webhook 推送。如需对单校转正，运行 `node tools/promote-collect-only.mjs --school=<学校ID> --apply`。',
    '',
    '### 达标候选 Top 30',
    '',
    '| 学校 | 栏目 | 归档条数 | 杂项占比 | 状态 |',
    '|---|---|---:|---:|---|',
  ];
  for (const r of result.ready.slice(0, 30)) {
    lines.push(`| ${r.schoolName} (${r.schoolId}) | ${r.sourceName} | ${r.items} | ${(r.noiseRatio * 100).toFixed(1)}% | 可转正 |`);
  }
  if (result.watching.length > 0) {
    lines.push('', '### 继续观察样本（前 30）', '', '| 学校 | 栏目 | 归档条数 | 原因 |', '|---|---|---:|---|');
    for (const r of result.watching.slice(0, 30)) {
      lines.push(`| ${r.schoolName} (${r.schoolId}) | ${r.sourceName} | ${r.items} | ${r.reasons.join('；')} |`);
    }
  }
  return lines.join('\n') + '\n';
}

function applyPromote(configDir, targets) {
  const targetSet = new Set(targets.map((r) => scopedKey(r.schoolId, r.sourceId)));
  const files = fs.readdirSync(configDir).filter((f) => f.endsWith('.yaml'));
  let changedSources = 0;
  let changedFiles = 0;
  for (const f of files) {
    const p = path.join(configDir, f);
    const txt = fs.readFileSync(p, 'utf8');
    const schoolMatch = txt.match(/^school:\s*["']?([^"'\r\n]+)["']?/m);
    if (!schoolMatch) continue;
    const schoolId = schoolMatch[1].trim();
    const eol = txt.includes('\r\n') ? '\r\n' : '\n';
    const lines = txt.split(/\r?\n/);
    let currentSourceId = null;
    let fileChanged = false;
    const out = [];
    for (const line of lines) {
      const m = line.match(/^\s*-\s*id:\s*["']?([^"'\s#]+)["']?/);
      if (m) currentSourceId = m[1];
      if (
        currentSourceId &&
        targetSet.has(scopedKey(schoolId, currentSourceId)) &&
        /^\s*collectOnly:\s*true\b/.test(line)
      ) {
        changedSources += 1;
        fileChanged = true;
        continue;
      }
      out.push(line);
    }
    if (fileChanged) {
      fs.writeFileSync(p, out.join(eol), 'utf8');
      changedFiles += 1;
    }
  }
  return { changedSources, changedFiles };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const args = process.argv.slice(2);
  const argVal = (name) => {
    const hit = args.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : '';
  };
  const outFile = argVal('out');
  const schoolFilter = argVal('school');
  const apply = args.includes('--apply');

  const configDir = path.join(repo, 'config', 'schools');
  let configs = loadSchoolConfigs(configDir);
  if (schoolFilter) configs = configs.filter((c) => c.school === schoolFilter);

  const histFile = path.join(repo, 'data', 'history.json');
  const histItems = fs.existsSync(histFile) ? JSON.parse(fs.readFileSync(histFile, 'utf8')).items ?? [] : [];
  const runs = loadRuns(path.join(repo, 'data', 'runs.json'));

  const result = evaluateCollectOnlySources(configs, histItems, runs);
  if (apply) {
    const { changedSources, changedFiles } = applyPromote(configDir, result.ready);
    console.log(`已转正 ${changedSources} 个源（涉及 ${changedFiles} 个 YAML 文件），跳过观察中 ${result.watching.length} 个源`);
  }
  const md = renderPromoteMarkdown(result);
  if (outFile) {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, md, 'utf8');
    console.log(`已写出转正评估报告：${outFile}（达标 ${result.ready.length} / 观察 ${result.watching.length}）`);
  } else if (!apply) {
    process.stdout.write(md);
  }
}
