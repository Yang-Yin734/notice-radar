// P0 补采工具：扫描 index.json 中 status=active 但暂为 0 条的空壳学校并分批无通知补采。
// 使用独立临时目录隔离各 worker 的 state/history/runs，结束后单线程合并回 data/，避免并发写竞态。
//
// 用法：
//   node tools/poll-empty-schools.mjs --limit=15 --timeout=12000
//   node tools/poll-empty-schools.mjs --limit=600 --concurrency=8 --timeout=10000
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { appendHistory, loadHistory, saveHistory } from '../src/core/history.ts';
import { loadState, saveState } from '../src/core/dedupe.ts';
import { DEFAULT_WINDOW, loadRuns, saveRuns } from '../src/core/runs.ts';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const valOf = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const LIMIT = Math.max(1, Number(valOf('limit', '20')) || 20);
const OFFSET = Math.max(0, Number(valOf('offset', '0')) || 0);
const TIMEOUT = Math.max(2000, Number(valOf('timeout', '15000')) || 15000);
const CONCURRENCY = Math.max(1, Math.min(12, Number(valOf('concurrency', '8')) || 8));

const indexFile = path.join(repo, 'docs', 'data', 'schools', 'index.json');
if (!fs.existsSync(indexFile)) {
  console.error('缺少 docs/data/schools/index.json，先跑 node tools/build-schools.mjs');
  process.exit(1);
}

const idx = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
const configDir = path.join(repo, 'config', 'schools');
const allYamls = fs.readdirSync(configDir).filter((f) => f.endsWith('.yaml'));
const emptySchools = (idx.schools ?? []).filter((s) => s.status === 'active' && (s.total ?? 0) === 0);
const targets = [];
for (const s of emptySchools) {
  const prefixes = [s.id, ...(s.code && s.code !== s.id ? [s.code] : [])];
  const matched = allYamls.filter((f) => prefixes.some((p) => f === `${p}.yaml` || f.startsWith(`${p}-`)));
  for (const f of matched) {
    targets.push({
      id: `${s.id}__${f.replace(/\.yaml$/, '')}`,
      schoolId: s.id,
      name: s.name,
      cfg: path.join(configDir, f),
    });
  }
}

const batch = targets.slice(OFFSET, OFFSET + LIMIT);
console.log(
  `空壳已接入学校 ${emptySchools.length} 所（匹配 yaml 任务 ${targets.length} 个）；本次处理 ${batch.length} 个（offset=${OFFSET}, concurrency=${CONCURRENCY}, timeout=${TIMEOUT}ms）`,
);
if (batch.length === 0) process.exit(0);

const workRoot = path.join(repo, 'tmp', 'empty-poll-work');
fs.rmSync(workRoot, { recursive: true, force: true });
fs.mkdirSync(workRoot, { recursive: true });

const dataDir = path.join(repo, 'data');
const mainHistoryFile = path.join(dataDir, 'history.json');
const mainStateFile = path.join(dataDir, 'state.json');
const mainRunsFile = path.join(dataDir, 'runs.json');
const beforeHistory = loadHistory(mainHistoryFile);
const beforeCount = beforeHistory.items.length;

function runOne(target) {
  return new Promise((resolve) => {
    const dir = path.join(workRoot, target.id);
    fs.mkdirSync(dir, { recursive: true });
    const statePath = path.join(dir, 'state.json');
    const child = spawn(
      process.execPath,
      [
        path.join(repo, 'src', 'cli.ts'),
        'run',
        `--config=${target.cfg}`,
        `--state=${statePath}`,
        '--no-notify',
        '--no-detail',
        `--timeout=${TIMEOUT}`,
        '--fetch-retries=0',
        '--concurrency=2',
      ],
      { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => child.kill('SIGKILL'), TIMEOUT * 3 + 15000);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ target, dir, ok: code === 0, code });
    });
  });
}

let done = 0;
let okSchools = 0;
let failSchools = 0;
let cursor = 0;
const results = [];
const verbose = batch.length <= 30;

await Promise.all(
  Array.from({ length: Math.min(CONCURRENCY, batch.length) }, async () => {
    while (cursor < batch.length) {
      const cur = batch[cursor++];
      const res = await runOne(cur);
      results.push(res);
      done += 1;
      if (res.ok) okSchools += 1;
      else failSchools += 1;
      if (verbose) {
        console.log(`${res.ok ? '✓' : '✗'} ${cur.name}（${cur.id}）`);
      } else if (done % 50 === 0 || done === batch.length) {
        console.log(`进度：${done}/${batch.length}（成功 ${okSchools} / 失败 ${failSchools}）`);
      }
    }
  }),
);

// 单线程安全合并回 data/history.json、data/state.json、data/runs.json
const mainHistory = loadHistory(mainHistoryFile);
const mainState = loadState(mainStateFile);
const mainRuns = loadRuns(mainRunsFile);
const seenEventsSet = new Set(mainState.seenEvents ?? []);
let totalAdded = 0;
let totalMerged = 0;
let schoolsWithNew = 0;

for (const res of results) {
  const hFile = path.join(res.dir, 'history.json');
  if (fs.existsSync(hFile)) {
    const h = loadHistory(hFile);
    if (h.items.length > 0) {
      const { added, merged } = appendHistory(mainHistory, h.items);
      totalAdded += added;
      totalMerged += merged;
      if (added > 0) schoolsWithNew += 1;
    }
  }
  const sFile = path.join(res.dir, 'state.json');
  if (fs.existsSync(sFile)) {
    const s = loadState(sFile);
    for (const [k, ids] of Object.entries(s.seen ?? {})) {
      const prev = mainState.seen[k] ?? [];
      const set = new Set(prev);
      for (const id of ids) set.add(id);
      mainState.seen[k] = [...set].slice(-500);
    }
    for (const ev of s.seenEvents ?? []) seenEventsSet.add(ev);
    if (s.lastRun && (!mainState.lastRun || s.lastRun > mainState.lastRun)) {
      mainState.lastRun = s.lastRun;
    }
  }
  const rFile = path.join(res.dir, 'runs.json');
  if (fs.existsSync(rFile)) {
    const r = loadRuns(rFile);
    for (const [k, list] of Object.entries(r.sources ?? {})) {
      const prev = mainRuns.sources[k] ?? [];
      mainRuns.sources[k] = [...prev, ...list].slice(-DEFAULT_WINDOW);
    }
    if (r.checks) {
      mainRuns.checks = mainRuns.checks ?? {};
      for (const [k, c] of Object.entries(r.checks)) {
        const prev = mainRuns.checks[k];
        if (!prev || (c.checkedAt && c.checkedAt >= prev.checkedAt)) {
          mainRuns.checks[k] = c;
        }
      }
    }
    if (r.updatedAt && r.updatedAt > mainRuns.updatedAt) {
      mainRuns.updatedAt = r.updatedAt;
    }
  }
}

mainState.seenEvents = [...seenEventsSet].slice(-5000);
saveHistory(mainHistory, mainHistoryFile);
saveState(mainStateFile, mainState);
saveRuns(mainRuns, mainRunsFile);
fs.rmSync(workRoot, { recursive: true, force: true });

console.log(
  `补采汇总：成功 ${okSchools} / 失败 ${failSchools}；新获条目学校 ${schoolsWithNew} 所；归档条目 ${beforeCount} → ${mainHistory.items.length}（新增 ${totalAdded}，合并 ${totalMerged}）`,
);
