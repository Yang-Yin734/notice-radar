import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { catchUpPages, catchUpPlan, hasWorkingPagination } from '../src/core/catchup.ts';
import type { SourceConfig } from '../src/core/config.ts';

// 补抓加深（catch-up）：断档之后成功的那一轮多抓几页，把断档期间的通知捞回来。
// 只对翻页机制已知可用的源加深；?page= 会被站点忽略的源不动。

const source = (over: Partial<SourceConfig> = {}): SourceConfig =>
  ({
    id: 'jwc-important',
    name: '教务处·重要公告',
    url: 'https://www.jwc.uestc.edu.cn/tzgg.htm',
    adapter: 'html-list',
    baseUrl: 'https://www.jwc.uestc.edu.cn',
    selectors: { item: 'ul.list li', title: 'h3', link: 'a@href', date: 'span', nextPage: 'span.p_next a@href' },
    pages: 2,
    ...over,
  }) as SourceConfig;

const daysAgo = (n: number, from = new Date('2026-12-10T12:00:00Z')): string =>
  new Date(from.getTime() - n * 86400000).toISOString();
const NOW = new Date('2026-12-10T12:00:00Z');

test('补抓：没有可用翻页机制的源不加深（?page= 会被站点忽略，白发请求）', () => {
  const noPager = source({ selectors: { item: 'ul.list li', title: 'h3', link: 'a@href', date: 'span' } });
  assert.equal(hasWorkingPagination(noPager), false);
  assert.equal(catchUpPages(noPager, daysAgo(30), NOW), 2, '断档再久也不加深');

  const withPager = source();
  assert.equal(hasWorkingPagination(withPager), true);
  const withPlaceholder = source({ url: 'https://example.com/list_{page}.htm', selectors: undefined });
  assert.equal(hasWorkingPagination(withPlaceholder), true);
});

test('补抓：断档 ≤1 天不加深；之后每 2 天多抓 1 页，最多补 4 页、总页数封顶 8 页', () => {
  const s = source(); // 平时 2 页
  assert.equal(catchUpPages(s, daysAgo(0), NOW), 2);
  assert.equal(catchUpPages(s, daysAgo(0.5), NOW), 2);
  assert.equal(catchUpPages(s, daysAgo(1), NOW), 2);
  assert.equal(catchUpPages(s, daysAgo(3), NOW), 3, '3 天断档补 1 页');
  assert.equal(catchUpPages(s, daysAgo(5), NOW), 4, '5 天断档补 2 页');
  assert.equal(catchUpPages(s, daysAgo(9), NOW), 6, '9 天断档补 4 页');
  assert.equal(catchUpPages(s, daysAgo(30), NOW), 6, '再久也只补 4 页');
  assert.equal(catchUpPages(s, null, NOW), 4, '从未成功过：多抓 2 页做首次兜底');
  assert.equal(catchUpPages(s, 'not-a-date', NOW), 2, '上次成功时间解析不出：不加深');
  assert.equal(catchUpPages(s, daysAgo(-1), NOW), 2, '上次成功在"未来"（时钟 skew）：不加深');
});

test('补抓：总页数封顶 8 页', () => {
  const s = source({ pages: 7 });
  assert.equal(catchUpPages(s, daysAgo(30), NOW), 8);
  const s2 = source({ pages: 8 });
  assert.equal(catchUpPages(s2, daysAgo(30), NOW), 8);
});

test('补抓：plan 只列出被加深的源', () => {
  const sources = [
    source({ id: 'a', pages: 1 }),
    source({ id: 'b', pages: 1, selectors: { item: 'ul.list li', title: 'h3', link: 'a@href', date: 'span' } }),
    source({ id: 'c', pages: 2 }),
  ];
  const plan = catchUpPlan(
    sources,
    new Map([
      ['a', daysAgo(5)],
      ['b', daysAgo(5)],
      ['c', daysAgo(0)],
    ]),
    NOW,
  );
  assert.deepEqual([...plan.entries()], [['a', 3]], '只有 a 被加深（b 没翻页机制，c 没断档）');
});

// ---- 端到端：跑真 CLI，断档 5 天的源本轮应抓 3 页（平时 1 页）----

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

test('补抓端到端：断档 5 天的源跑 run 时自动抓 3 页（平时 1 页），不断档的源不动', async () => {
  const s = await serve((req, res) => {
    const send = (body: string, status = 200) => {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
      res.end(body);
    };
    if (req.url === '/list.htm') {
      send(listPage([['标题A', '/info/a.htm', '2026-12-10']], '/list/2.htm'));
    } else if (req.url === '/list/2.htm') {
      send(listPage([['标题B', '/info/b.htm', '2026-12-09']], '/list/3.htm'));
    } else if (req.url === '/list/3.htm') {
      send(listPage([['标题C', '/info/c.htm', '2026-12-08']]));
    } else if (req.url === '/fresh.htm') {
      send(listPage([['标题D', '/info/d.htm', '2026-12-10']]));
    } else {
      send('not found', 404);
    }
  });

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'notice-radar-catchup-'));
  const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  try {
    const cfgPath = path.join(tmp, 'test.yaml');
    fs.writeFileSync(
      cfgPath,
      `school: test
name: 测试大学
notify: []
sources:
  - id: stale-src
    name: 断档源
    url: ${s.url}/list.htm
    adapter: html-list
    baseUrl: ${s.url}
    pages: 1
    selectors:
      item: ul.list li
      title: h3
      link: a@href
      date: span
      nextPage: span.p_next a@href
  - id: fresh-src
    name: 刚成功过的源
    url: ${s.url}/fresh.htm
    adapter: html-list
    baseUrl: ${s.url}
    pages: 1
    selectors:
      item: ul.list li
      title: h3
      link: a@href
      date: span
      nextPage: span.p_next a@href
`,
      'utf8',
    );

    // runs.json：stale-src 上次成功是 5 天前，fresh-src 是 1 小时前
    const now = Date.now();
    fs.writeFileSync(
      path.join(tmp, 'runs.json'),
      JSON.stringify(
        {
          version: 1,
          updatedAt: new Date(now - 3600000).toISOString(),
          sources: {},
          checks: {
            'test:stale-src': {
              name: '断档源',
              checkedAt: new Date(now - 5 * 86400000).toISOString(),
              lastSuccessAt: new Date(now - 5 * 86400000).toISOString(),
              outcome: 'ok',
              status: 200,
              items: 1,
            },
            'test:fresh-src': {
              name: '刚成功过的源',
              checkedAt: new Date(now - 3600000).toISOString(),
              lastSuccessAt: new Date(now - 3600000).toISOString(),
              outcome: 'ok',
              status: 200,
              items: 1,
            },
          },
        },
        null,
        2,
      ),
      'utf8',
    );

    // 注意：必须用异步 spawn，不能用 spawnSync —— spawnSync 会冻住本进程的事件循环，
    // 上面那个本地服务器就收不到 CLI 子进程的请求，子进程会一直等到 fetch 超时。
    const runCli = (): Promise<{ status: number | null; out: string }> =>
      new Promise((resolve, reject) => {
        const child = spawn(
          process.execPath,
          [
            'src/cli.ts', 'run', `--config=${cfgPath}`, `--state=${path.join(tmp, 'state.json')}`,
            '--dry', '--no-detail', '--no-notify', '--delay=0', '--fetch-retries=0',
          ],
          { cwd: pkgRoot },
        );
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (d) => (stdout += d));
        child.stderr.on('data', (d) => (stderr += d));
        child.on('error', reject);
        child.on('close', (status) => resolve({ status, out: `${stdout}\n${stderr}` }));
      });

    const { status, out } = await runCli();
    assert.equal(status, 0, `run 应成功退出，实际 ${status}：\n${out}`);

    // 断档 5 天：1 + floor(5/2) = 3 页
    assert.match(out, /补抓加深：断档源 上次成功距今较久，本轮抓 3 页（平时 1 页）/, out);
    assert.match(out, /stale-src: 第 1\/3 页解析 1 条/, out);
    assert.match(out, /stale-src: 第 2\/3 页解析 1 条/, out);
    assert.match(out, /stale-src: 第 3\/3 页解析 1 条/, out);
    // 刚成功过的源不加深：仍是 1 页（单页源不打逐页日志），不打补抓日志
    assert.doesNotMatch(out, /补抓加深：刚成功过的源/, out);
    assert.match(out, /✓ 刚成功过的源：.*解析 1 → 过滤后 1 → 新增 1/, out);
    assert.doesNotMatch(out, /fresh-src: 第 1\/3 页/, out);
  } finally {
    await s.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
