#!/usr/bin/env node
// 补齐历史版本的 tag 与 Release。
//
// 背景：这个项目一直只往 `android-latest`（滚动 Release）上传 APK，从不打 tag，
// 于是 Releases 页面停在 v0.10.0，而 CHANGELOG 已经写到 0.15.x —— 同一件事两处记录，
// 一处断了就没人知道。这个脚本按 CHANGELOG 的版本列表回填：
//   每个版本 → 找到 package.json 里该版本号**首次出现**的那次提交 → 打 tag（annotated）
//            → 发一条 Release，正文由 tools/release-notes.mjs 从 CHANGELOG 派生
//
// 用法：
//   $env:GITHUB_TOKEN = '<token>'
//   node tools/backfill-releases.mjs --dry-run        # 只打印计划，不动远端
//   node tools/backfill-releases.mjs                  # 真执行
//   node tools/backfill-releases.mjs --from=0.13.0    # 只补某版本之后
//
// 已存在的 tag / Release 一律跳过（幂等），可以反复跑。

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const REPO = 'Yang-Yin734/notice-radar';
const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const FROM = (args.find((a) => a.startsWith('--from=')) || '').split('=')[1] || null;
const TOKEN = process.env.GITHUB_TOKEN || '';

if (!DRY && !TOKEN) {
  console.error('缺 GITHUB_TOKEN（先 $env:GITHUB_TOKEN = ... ）。只想看计划加 --dry-run。');
  process.exit(1);
}

// 本机 gitconfig 里写死了 http.proxy（v2rayN 没开时会直接连不上），
// 所以这里统一把代理清掉走直连 —— GitHub 直连是可用的，代理反而是单点故障。
const git = (a) =>
  execFileSync('git', ['-c', 'http.proxy=', '-c', 'https.proxy=', ...a], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }).trim();

// ── 1. 版本号 → 首次出现的提交 ───────────────────────────────────────────
// 只看改了 package.json 的提交（从旧到新），取每个版本号第一次出现的那次。
// 不能简单地 `git log -S '"version": "0.10.5"'`：那样拿到的是最近一次匹配，会把 tag 打晚。
const commits = git(['log', '--reverse', '--format=%H|%ad', '--date=short', '--', 'package.json'])
  .split('\n')
  .filter(Boolean);

const firstSeen = new Map();
for (const line of commits) {
  const [sha, date] = line.split('|');
  let version;
  try {
    version = JSON.parse(git(['show', `${sha}:package.json`])).version;
  } catch {
    continue;
  }
  if (version && !firstSeen.has(version)) firstSeen.set(version, { sha, date });
}

// ── 2. CHANGELOG 里的版本列表（按文件顺序 = 从新到旧） ─────────────────────
// 标题必须是 `## v1.2.3 — 日期` 这种正式条目；`## v0.1.0 之后、v0.2.0 之前` 是叙述性小标题，不是版本。
const versionList = [
  ...readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8').matchAll(/^## v(\d+\.\d+\.\d+)\s*[—-]/gm),
].map((m) => m[1]);
const versions = [...new Set(versionList)].reverse(); // 去重 → 升序，方便按时间回填

// ── 3. 远端已有什么（幂等用） ─────────────────────────────────────────────
async function api(path, init = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      'User-Agent': 'notice-radar-backfill',
      Accept: 'application/vnd.github+json',
      ...(init.body ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!res.ok) throw new Error(`${res.status} ${path} → ${typeof json === 'string' ? json.slice(0, 200) : JSON.stringify(json).slice(0, 200)}`);
  return json;
}

const existingTags = new Set(git(['tag', '--list']).split('\n').filter(Boolean));
// 试运行也要查远端，否则会把"已经有的版本"也算成待办
const rels = await api(`/repos/${REPO}/releases?per_page=100`);
const existingReleases = new Set(rels.map((r) => r.tag_name));
const remoteTags = new Set(
  git(['ls-remote', '--tags', 'origin']).split('\n').map((l) => (l.split('refs/tags/')[1] || '').replace(/\^\{\}$/, '')).filter(Boolean),
);

// ── 4. 逐版本回填 ────────────────────────────────────────────────────────
const cmp = (a, b) => {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
};

const plan = [];
for (const v of versions) {
  if (FROM && cmp(v, FROM) < 0) continue;
  const tag = `v${v}`;
  const hit = firstSeen.get(v);
  if (!hit) {
    plan.push({ v, tag, skip: 'package.json 里没有这个版本号的提交（可能一次提交跳了多个号）' });
    continue;
  }
  if (existingTags.has(tag) && existingReleases.has(tag)) {
    plan.push({ v, tag, skip: 'tag 与 Release 都已存在' });
    continue;
  }
  if (remoteTags.has(tag) && existingReleases.has(tag)) {
    plan.push({ v, tag, skip: '远端 tag 与 Release 都已存在' });
    continue;
  }
  plan.push({ v, tag, sha: hit.sha, date: hit.date });
}

console.log(`CHANGELOG 里 ${versions.length} 个版本，package.json 里 ${firstSeen.size} 个版本号`);
console.log('');
console.log('版本    日期        提交       计划');
console.log('------  ----------  ---------  ------------------------------');
for (const p of plan) {
  console.log(
    `${p.tag.padEnd(7)} ${(p.date || '-').padEnd(11)} ${(p.sha ? p.sha.slice(0, 8) : '-').padEnd(10)} ${p.skip || '打 tag + 发 Release'}`,
  );
}

const todo = plan.filter((p) => !p.skip);
console.log('');
console.log(`需要回填 ${todo.length} 个版本${DRY ? '（--dry-run，未动远端）' : ''}`);

if (DRY || todo.length === 0) process.exit(0);

// ── 5. 执行 ──────────────────────────────────────────────────────────────
let ok = 0;
for (const p of todo) {
  // 说明正文一律从 CHANGELOG 派生（与 android.yml 里那步同一套逻辑）
  const body = execFileSync('node', [new URL('./release-notes.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), p.v], {
    encoding: 'utf8',
  });
  const title = (readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8').match(new RegExp(`^## v${p.v.replace(/\./g, '\\.')}([^\\n]*)`, 'm')) || [])[1] || '';
  try {
    const rel = await api(`/repos/${REPO}/releases`, {
      method: 'POST',
      body: JSON.stringify({
        tag_name: p.tag,
        target_commitish: p.sha,
        name: `${p.tag}${title.trim() ? ` —— ${title.replace(/^\s*—\s*/, '')}` : ''}`.slice(0, 120),
        body,
        draft: false,
        prerelease: false,
      }),
    });
    ok++;
    console.log(`✓ ${p.tag} （${p.sha.slice(0, 8)}）${rel.html_url}`);
  } catch (e) {
    // 单个失败不打断整批：剩下的版本仍然值得回填
    console.log(`✗ ${p.tag}  ${e.message}`);
  }
  await new Promise((r) => setTimeout(r, 400)); // 别把 API 打太急
}
console.log('');
console.log(`完成：${ok}/${todo.length}`);