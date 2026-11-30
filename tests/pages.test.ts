import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { nextPageUrl } from '../src/adapters/html-list.ts';
import type { SourceConfig } from '../src/core/config.ts';

// 翻页跟链（issue #7 的后半段）：
//   ?page=N 会被很多站点直接忽略（教务处新版、新闻网实测都原样返回第 1 页），
//   真正的第二页藏在页内「下页」链接里（博达 CMS 的 tzgg/294.htm 这类倒序静态分页）。
//   配了 selectors.nextPage + pages > 1 时就跟链抓，没配时沿用 ?page= / {page}。

const source = (over: Partial<SourceConfig> = {}): SourceConfig =>
  ({
    id: 'jwc-important',
    name: '教务处·重要公告',
    url: 'https://www.jwc.uestc.edu.cn/tzgg.htm',
    adapter: 'html-list',
    baseUrl: 'https://www.jwc.uestc.edu.cn',
    selectors: { item: 'ul.list li', title: 'h3', link: 'a@href', date: 'span' },
    ...over,
  }) as SourceConfig;

const PAGER = '<span class="p_next p_fun"><a href="tzgg/294.htm">下页</a></span>';

test('翻页：从页内「下页」链接抽出第二页地址（相对链接补全）', () => {
  const html = `<ul class="list"><li><a href="info/1/1.htm"><h3>标题</h3><span>2026-11-30</span></a></li></ul>${PAGER}`;
  assert.equal(
    nextPageUrl(html, source({ selectors: { item: 'ul.list li', title: 'h3', link: 'a@href', date: 'span', nextPage: 'span.p_next a@href' } })),
    'https://www.jwc.uestc.edu.cn/tzgg/294.htm',
  );
});

test('翻页：没有下页链接（末页）时返回 null', () => {
  const html = '<ul class="list"><li><a href="info/1/1.htm"><h3>标题</h3><span>2026-11-30</span></a></li></ul><span class="p_next p_fun_d">下页</span>';
  assert.equal(
    nextPageUrl(html, source({ selectors: { item: 'ul.list li', title: 'h3', link: 'a@href', date: 'span', nextPage: 'span.p_next a@href' } })),
    null,
  );
});

test('翻页：没配 nextPage 选择器时返回 null（走 ?page= 老路）', () => {
  assert.equal(nextPageUrl(`<ul></ul>${PAGER}`, source()), null);
});

// ---- 端到端：跑真 CLI（doctor）对本地服务器翻页 ----

interface Server {
  url: string;
  close: () => Promise<void>;
}

async function serve(handler: http.RequestListener): Promise<Server> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

const listPage = (items: [string, string, string][], nextHref?: string): string => {
  const lis = items
    .map(([title, href, date]) => `<li><a href="${href}"><h3>${title}</h3><span>${date}</span></a></li>`)
    .join('');
  const pager = nextHref ? `<span class="p_next"><a href="${nextHref}">下页</a></span>` : '';
  return `<html><body><ul class="list">${lis}</ul>${pager}</body></html>`;
};

test('翻页端到端：跟链抓两页、跨页去重；{page} 老路与第二页失败保留第 1 页都正常', async () => {
  const s = await serve((req, res) => {
    const send = (body: string, status = 200) => {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
      res.end(body);
    };
    if (req.url === '/list.htm') {
      send(listPage([['标题A', '/info/a.htm', '2026-11-30'], ['标题B', '/info/b.htm', '2026-11-29']], '/list/2.htm'));
    } else if (req.url === '/list/2.htm') {
      // B 重复出现（挂两页的同一条），C 是新条目
      send(listPage([['标题B', '/info/b.htm', '2026-11-29'], ['标题C', '/info/c.htm', '2026-11-28']]));
    } else if (req.url === '/p_1.htm') {
      send(listPage([['标题D', '/info/d.htm', '2026-11-30']]));
    } else if (req.url === '/p_2.htm') {
      send(listPage([['标题E', '/info/e.htm', '2026-11-29']]));
    } else if (req.url === '/bad.htm') {
      send(listPage([['标题F', '/info/f.htm', '2026-11-30']], '/bad/2.htm'));
    } else if (req.url === '/bad/2.htm') {
      send('boom', 500);
    } else {
      send('not found', 404);
    }
  });

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'notice-radar-pages-'));
  const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  try {
    const cfgPath = path.join(tmp, 'test.yaml');
    fs.writeFileSync(
      cfgPath,
      `school: test
name: 测试大学
notify: []
sources:
  - id: follow-src
    name: 跟链源
    url: ${s.url}/list.htm
    adapter: html-list
    baseUrl: ${s.url}
    pages: 2
    selectors:
      item: ul.list li
      title: h3
      link: a@href
      date: span
      nextPage: span.p_next a@href
  - id: placeholder-src
    name: 占位符源
    url: ${s.url}/p_{page}.htm
    adapter: html-list
    baseUrl: ${s.url}
    pages: 2
    selectors:
      item: ul.list li
      title: h3
      link: a@href
      date: span
  - id: badpage-src
    name: 第二页挂掉的源
    url: ${s.url}/bad.htm
    adapter: html-list
    baseUrl: ${s.url}
    pages: 2
    selectors:
      item: ul.list li
      title: h3
      link: a@href
      date: span
      nextPage: span.p_next a@href
`,
      'utf8',
    );

    // 注意：必须用异步 spawn，不能用 spawnSync —— spawnSync 会冻住本进程的事件循环，
    // 上面那个本地服务器就收不到 CLI 子进程的请求，子进程会一直等到 fetch 超时。
    const runDoctor = (cfgPath: string, statePath: string): Promise<{ status: number | null; out: string }> =>
      new Promise((resolve, reject) => {
        const child = spawn(
          process.execPath,
          ['src/cli.ts', 'doctor', `--config=${cfgPath}`, `--state=${statePath}`, '--delay=0', '--fetch-retries=0'],
          { cwd: pkgRoot },
        );
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (d) => (stdout += d));
        child.stderr.on('data', (d) => (stderr += d));
        child.on('error', reject);
        child.on('close', (status) => resolve({ status, out: `${stdout}\n${stderr}` }));
      });

    const { status, out } = await runDoctor(cfgPath, path.join(tmp, 'state.json'));
    assert.equal(status, 0, `doctor 应成功退出，实际 ${status}：\n${out}`);

    // 跟链：两页共 4 条，B 跨页重复，去重后 3 条
    assert.match(out, /follow-src: 第 1\/2 页解析 2 条（去重后累计 2 条）/, out);
    assert.match(out, /follow-src: 第 2\/2 页解析 2 条（去重后累计 3 条）/, out);
    // {page} 老路：两页各 1 条，共 2 条
    assert.match(out, /placeholder-src: 第 1\/2 页解析 1 条（去重后累计 1 条）/, out);
    assert.match(out, /placeholder-src: 第 2\/2 页解析 1 条（去重后累计 2 条）/, out);
    // 第二页失败：保留第 1 页的 1 条，并且明确说出来（不静默降级）
    assert.match(out, /badpage-src: 第 2\/2 页失败（HTTP 500），保留前 1 页的 1 条/, out);
  } finally {
    await s.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
