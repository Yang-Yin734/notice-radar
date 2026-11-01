// 把本轮每次抓取的结构化报告写进 Actions 摘要，便于直接查看失败源与耗时。
import fs from 'node:fs';
import path from 'node:path';

const dir = process.env.NOTICE_RADAR_REPORT_DIR || 'run-reports';
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => name.endsWith('.json')).sort() : [];
if (files.length === 0) {
  console.log('本轮没有抓取报告（可能在运行命令前被跳过或失败）。');
  process.exit(0);
}

const rows = files.map((name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
const lines = ['## 抓取报告', '', '| 学校 | 时间（UTC） | 成功/失败/跳过 | 新增 | 耗时 |', '| --- | --- | --- | ---: | ---: |'];
for (const row of rows) {
  const counts = ['ok', 'fail', 'skipped'].map((outcome) => row.sources.filter((source) => source.outcome === outcome).length);
  const tookSeconds = Math.round((Date.parse(row.completedAt) - Date.parse(row.startedAt)) / 1000);
  lines.push(`| ${row.school} | ${row.startedAt.slice(0, 19).replace('T', ' ')} | ${counts.join('/')} | ${row.newCount} | ${tookSeconds}s |`);
  for (const source of row.sources.filter((source) => source.outcome === 'fail')) {
    lines.push(`| ↳ ${source.name.replaceAll('|', '\\|')} | ${source.status ?? '网络错误'} | 失败 | 0 | ${Math.round(source.tookMs / 1000)}s |`);
  }
}
const summary = `${lines.join('\n')}\n`;
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
