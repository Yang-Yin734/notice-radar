// P4 每周源健康巡检：汇总 1200+ YAML 源状态与空壳学校数量。
//
// 用法：
//   node tools/weekly-audit.mjs
//   node tools/weekly-audit.mjs --out=tmp/weekly-audit.md
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSchoolConfigs } from '../src/core/config.ts';
import { loadRuns } from '../src/core/runs.ts';
import { auditSources, renderAuditMarkdown } from '../src/core/source-audit.ts';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outArg = process.argv.find((a) => a.startsWith('--out='));
const outFile = outArg ? outArg.slice('--out='.length) : '';

const configDir = path.join(repo, 'config', 'schools');
const configured = loadSchoolConfigs(configDir).flatMap((cfg) =>
  (cfg.sources ?? [])
    .filter((s) => s.enabled !== false)
    .map((s) => ({
      schoolId: cfg.school,
      schoolName: cfg.name || cfg.school,
      sourceId: s.id,
      sourceName: s.name || s.id,
      url: s.url,
      requiresBrowser: Boolean(s.requiresBrowser),
    })),
);

const runs = loadRuns(path.join(repo, 'data', 'runs.json'));
const report = auditSources(configured, runs);

let emptySection = '';
const indexFile = path.join(repo, 'docs', 'data', 'schools', 'index.json');
if (fs.existsSync(indexFile)) {
  const idx = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  const active = (idx.schools ?? []).filter((s) => s.status === 'active');
  const withData = active.filter((s) => (s.total ?? 0) > 0).length;
  const zeroData = active.length - withData;
  emptySection = [
    '',
    '## 空壳学校覆盖率',
    '',
    `- 已配置学校：**${active.length}** 所`,
    `- 已有真实数据：**${withData}** 所（${active.length ? ((withData / active.length) * 100).toFixed(1) : '0.0'}%）`,
    `- 暂为空数据（采集中）：**${zeroData}** 所`,
    '',
    '可使用 `node tools/poll-empty-schools.mjs --limit=30` 分批补采。',
  ].join('\n');
}

const md = `${renderAuditMarkdown(report)}\n${emptySection}\n`;
if (outFile) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, md, 'utf8');
  console.log(`已写出周巡检报告：${outFile}`);
} else {
  process.stdout.write(md);
}
