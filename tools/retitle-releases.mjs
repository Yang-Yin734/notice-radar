#!/usr/bin/env node
// 把已发布 Release 的标题统一成 CHANGELOG 里那句「vX.Y.Z — 一句话摘要」。
//
// 为什么需要这个：早期回填的 33 条 Release 标题是从 CHANGELOG 的版本标题直接取的，
// 而那时候版本标题只写了日期（`## v0.15.3 — 2026-10-31`），于是发布页上一串全是
// 「v0.15.3 —— 2026-10-31」这种没有信息量的标题，谁也不想点开。
// 现在 CHANGELOG 的版本标题自带摘要（`## v0.15.3 — 2026-10-31 · 图标减到四个元素…`），
// 这个脚本把线上已有的 Release 追平。
//
// 用法：
//   $env:GITHUB_TOKEN = ...
//   node tools/retitle-releases.mjs --dry-run   # 只看会改哪些
//   node tools/retitle-releases.mjs             # 真改
//
// 幂等：标题已经一致的跳过，跑多少遍都一样。

import { execFileSync } from 'node:child_process';

const REPO = 'Yang-Yin734/notice-radar';
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const DRY = process.argv.includes('--dry-run');
// --body 时连说明正文一起重刷（改了 CHANGELOG 正文之后要同步线上就得用它）。
const ALSO_BODY = process.argv.includes('--body');

if (!TOKEN) {
  console.error('缺少 GITHUB_TOKEN（需要有 repo 权限）');
  process.exit(1);
}

const releaseNotes = new URL('./release-notes.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

async function api(path, init = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'User-Agent': 'notice-radar-retitle',
      Accept: 'application/vnd.github+json',
      ...(init.body ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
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

// 线上全部 Release（含 android-latest 滚动包，它不在 CHANGELOG 里，会自然跳过）
const releases = [];
for (let page = 1; page <= 5; page++) {
  const batch = await api(`/repos/${REPO}/releases?per_page=100&page=${page}`);
  if (!batch.length) break;
  releases.push(...batch);
}

let changed = 0;
let skipped = 0;

for (const rel of releases) {
  const tag = rel.tag_name;
  const m = tag.match(/^v(\d+\.\d+\.\d+)$/);
  if (!m) {
    skipped += 1;
    continue; // android-latest 等非版本 tag 不动
  }
  const version = m[1];

  let want;
  try {
    want = execFileSync('node', [releaseNotes, version, '--title'], { encoding: 'utf8' }).trim();
  } catch {
    console.log(`? ${tag}  取不到标题，跳过`);
    skipped += 1;
    continue;
  }
  if (!want || want === `v${version}`) {
    console.log(`? ${tag}  CHANGELOG 里没有摘要，跳过`);
    skipped += 1;
    continue;
  }

  const nameChanged = rel.name !== want;
  // GitHub 存回来的正文与本地生成的可能只差行尾空白，按「逐行去尾空格后相等」判断
  const norm = (s) => (s || '').replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd()).join('\n').trim();
  const wantBody = ALSO_BODY ? execFileSync('node', [releaseNotes, version], { encoding: 'utf8' }) : null;
  const bodyChanged = ALSO_BODY && norm(rel.body) !== norm(wantBody);

  if (!nameChanged && !bodyChanged) {
    skipped += 1;
    continue;
  }

  const what = [nameChanged ? '标题' : null, bodyChanged ? '正文' : null].filter(Boolean).join(' + ');

  if (DRY) {
    console.log(`~ ${tag}  改${what}`);
    if (nameChanged) console.log(`    旧：${rel.name}\n    新：${want}`);
    changed += 1;
    continue;
  }

  try {
    const payload = {};
    if (nameChanged) payload.name = want;
    if (bodyChanged) payload.body = wantBody;
    await api(`/repos/${REPO}/releases/${rel.id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    console.log(`✓ ${tag}  ${what}${nameChanged ? `  ${want}` : ''}`);
    changed += 1;
  } catch (e) {
    console.log(`✗ ${tag}  ${e.message}`);
  }
  await new Promise((r) => setTimeout(r, 300));
}

console.log('');
console.log(`${DRY ? '将改' : '已改'} ${changed} 条，跳过 ${skipped} 条${DRY ? '（--dry-run，未动远端）' : ''}`);