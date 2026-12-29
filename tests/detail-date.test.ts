import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractActionUrlFromHtml,
  extractAttachmentsFromHtml,
  extractDetailFromHtml,
  extractPublishDateFromHtml,
} from '../src/core/detail.ts';

const NOW = new Date('2026-12-26T10:00:00+08:00');

test('详情页日期提取：meta 与 JSON-LD 优先命中', () => {
  assert.equal(
    extractPublishDateFromHtml('<head><meta name="PubDate" content="2026-12-10 09:30:00"></head><body>发布时间：2026-11-01</body>', { now: NOW }),
    '2026-12-10',
  );
  assert.equal(
    extractPublishDateFromHtml('<head><meta property="article:published_time" content="2026-11-28T08:00:00+08:00"></head>', { now: NOW }),
    '2026-11-28',
  );
  assert.equal(
    extractPublishDateFromHtml('<script type="application/ld+json">{"@type":"NewsArticle","datePublished":"2026-10-15"}</script>', { now: NOW }),
    '2026-10-15',
  );
});

test('详情页日期提取：time 标签与明确中文发布标签', () => {
  assert.equal(
    extractPublishDateFromHtml('<body><time datetime="2026-09-22T12:00:00Z">9月22日</time></body>', { now: NOW }),
    '2026-09-22',
  );
  assert.equal(
    extractPublishDateFromHtml(
      '<body><div>发布时间：2026年11月18日</div><p>考试时间为2027年3月20日，报名时间：2026年11月18-30日</p></body>',
      { now: NOW },
    ),
    '2026-11-18',
  );
  assert.equal(
    extractPublishDateFromHtml(
      '<body><div>发布日期：2026-12-10</div><p>时间：2026年12月10日至12月16日</p></body>',
      { now: NOW },
    ),
    '2026-12-10',
  );
});

test('详情页日期提取：裸时间/日期标签命中信息栏并避开报名时间与区间', () => {
  assert.equal(
    extractPublishDateFromHtml('<body><div>时间：2026-08-31&nbsp;&nbsp;来源：教务处</div></body>', { now: NOW }),
    '2026-08-31',
  );
  assert.equal(
    extractPublishDateFromHtml('<body><div>日期：2026-04-09 发布人：admin</div></body>', { now: NOW }),
    '2026-04-09',
  );
  assert.equal(
    extractPublishDateFromHtml(
      '<body><p>报名时间：2026-12-20，活动时间：2026-12-10至2026-12-16</p></body>',
      { now: NOW },
    ),
    null,
  );
});

test('详情页日期提取：短元信息容器可识别，多日期列表页不误判', () => {
  assert.equal(
    extractPublishDateFromHtml(
      '<body><div class="article-info"><span>2026-12-21</span> <span>点击数：123</span></div></body>',
      { now: NOW },
    ),
    '2026-12-21',
  );
  assert.equal(
    extractPublishDateFromHtml(
      '<body><div class="list-info">2026-09-15 2025-09-01 2024-09-04 培养方案汇编</div></body>',
      { now: NOW },
    ),
    null,
  );
});

test('详情页日期提取：严格拦截未来日期与超出 capDate 的日期', () => {
  assert.equal(
    extractPublishDateFromHtml('<head><meta name="PubDate" content="2026-12-27"></head>', { now: NOW }),
    null,
  );
  assert.equal(
    extractPublishDateFromHtml('<body><div>发布时间：2026-12-20</div></body>', { now: NOW, capDate: '2026-12-15' }),
    null,
  );
  assert.equal(
    extractPublishDateFromHtml('<body><div>发布时间：2026-12-14</div></body>', { now: NOW, capDate: '2026-12-15' }),
    '2026-12-14',
  );
});

test('详情页四项增强：提取附件清单、办事入口与一次解析汇总', () => {
  const html = `
    <nav><a href="/nav/system.htm">选课系统</a><a href="/nav/old.pdf">旧手册.pdf</a></nav>
    <article>
      <div>发布时间：2026-12-10</div>
      <p>请于2026年12月28日前完成报名，点击<a href="https://xk.example.edu.cn/apply">进入报名系统</a>办理。</p>
      <p>下载：<a href="/files/apply.docx">报名表.docx</a>、<a href="/files/apply.docx">重复报名表.docx</a>、<a href="/files/guide.pdf">操作指南.pdf</a></p>
    </article>
  `;
  const atts = extractAttachmentsFromHtml(html, 'https://jwc.example.edu.cn/info/1001.htm');
  assert.equal(atts.length, 2);
  assert.equal(atts[0].url, 'https://jwc.example.edu.cn/files/apply.docx');
  assert.equal(atts[1].url, 'https://jwc.example.edu.cn/files/guide.pdf');

  const act = extractActionUrlFromHtml(html, 'https://jwc.example.edu.cn/info/1001.htm');
  assert.equal(act, 'https://xk.example.edu.cn/apply');

  const detail = extractDetailFromHtml(html, {
    url: 'https://jwc.example.edu.cn/info/1001.htm',
    title: '关于开展2026年项目报名的通知',
    now: NOW,
  });
  assert.equal(detail.date, '2026-12-10');
  assert.equal(detail.deadline, '2026-12-28');
  assert.equal(detail.attachments.length, 2);
  assert.equal(detail.actionUrl, 'https://xk.example.edu.cn/apply');
});
