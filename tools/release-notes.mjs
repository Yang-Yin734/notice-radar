#!/usr/bin/env node
// 从 CHANGELOG.md 里抽出某一版的那一段，拼成 GitHub Release 的说明正文。
//
// 用法：node tools/release-notes.mjs 0.15.4 > /tmp/notes.md
//
// 为什么要单独一个脚本：`.github/workflows/android.yml` 每次打包完会顺手给版本号打 tag、
// 发一条版本 Release。Release 说明要跟 CHANGELOG 一致，否则两处各写一遍必然分叉
// （本项目就分叉过：Release 停在 v0.10.0，CHANGELOG 已经到 v0.15.4）。
// 所以 Release 正文一律从 CHANGELOG 派生，不手写。

import { readFileSync } from 'node:fs';

const version = (process.argv[2] || '').replace(/^v/, '').trim();
if (!version) {
  console.error('用法：node tools/release-notes.mjs <版本号，例 0.15.4> [--title]');
  console.error('  --title  只输出 Release 标题（`v0.15.4 — 一句话摘要`），不带正文');
  process.exit(1);
}
// Release 标题也从 CHANGELOG 的版本标题取，保证「标题」和「正文」出自同一段文字。
const titleOnly = process.argv.includes('--title');

const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');

// 按二级标题切段，找标题正好是 `v<version>` 的那一段。
// 不能用 `startsWith('v0.10.1')` —— v0.10.1 是 v0.10.19 的前缀，会串到后一个版本去（踩过）。
const esc = version.replace(/\./g, '\\.');
const sections = changelog.split(/\n## /);
const hit = sections.find((s) => new RegExp(`^v${esc}(?:\\s*—|\\s*$)`).test(s));

const header = [
  '## 下载',
  '',
  '- **[notice-radar.apk](https://github.com/Yang-Yin734/notice-radar/releases/download/android-latest/notice-radar.apk)** —— Android 7.0+；首次安装需在系统设置里允许安装未知来源应用。',
  '  这是**滚动更新**的地址，永远指向最新构建；本页附件是打 tag 当时的那一份。',
  '- 网页版：<https://yang-yin734.github.io/notice-radar/> —— 可以「添加到主屏幕」当轻应用用。',
  '',
  '## 这一版改了什么',
  '',
  '',
].join('\n');

const footer = [
  '',
  '---',
  '',
  '> 更早的版本看 [CHANGELOG.md](https://github.com/Yang-Yin734/notice-radar/blob/main/CHANGELOG.md)；',
  '> 抓取与调度现状看 [docs/monitoring.md](https://github.com/Yang-Yin734/notice-radar/blob/main/docs/monitoring.md)。',
].join('\n');

if (!hit) {
  // 版本号在 CHANGELOG 里找不到时不要吐半截文档 —— 说明脚本或版本号错了，让人一眼看见。
  process.stderr.write(`CHANGELOG.md 里没有 v${version} 的条目。\n`);
  if (titleOnly) {
    process.stdout.write(`v${version}\n`);
    process.exit(0);
  }
  process.stdout.write(
    header +
      `（CHANGELOG.md 里没找到 v${version} 的条目，请看 [CHANGELOG.md](https://github.com/Yang-Yin734/notice-radar/blob/main/CHANGELOG.md)。）` +
      footer +
      '\n',
  );
  process.exit(0);
}

// 第一行是标题（`v0.15.4 — 2026-11-01 · 一句话摘要`），正文从第二行开始。
const firstLine = (hit.split('\n')[0] || '').trim();
const body = hit.replace(/^[^\n]*\n/, '').trim();

if (titleOnly) {
  // `·` 后面才是摘要；老格式没有 `·` 时退化成「版本号 — 标题剩余部分」。
  const m = firstLine.match(/^(v\d+\.\d+\.\d+)\s*—\s*(.+)$/);
  let title = `v${version}`;
  if (m) {
    const rest = m[2];
    const summary = rest.includes('·') ? rest.split('·').slice(1).join('·').trim() : rest.trim();
    title = summary ? `${m[1]} — ${summary}` : m[1];
  }
  process.stdout.write(`${title}\n`);
  process.exit(0);
}

process.stdout.write(`${header}${body}${footer}\n`);