import assert from 'node:assert/strict';
import test from 'node:test';
import { escapeXml, renderRssFeed, toRfc822 } from '../src/core/feed.ts';
import type { FeedNotice } from '../src/core/feed.ts';

const sample = (over: Partial<FeedNotice> = {}): FeedNotice => ({
  id: 'id-1',
  sourceId: 'jwc',
  sourceName: '教务处·通知',
  school: 'uestc',
  title: '关于 <2026> & "测试" 通知',
  url: 'https://www.jwc.uestc.edu.cn/info/1.htm?a=1&b=2',
  date: '2026-12-07',
  firstSeenAt: '2026-12-07T04:00:00.000Z',
  tag: '教管',
  deadline: '2026-12-20',
  ...over,
});

test('RSS 生成器：正确转义 XML、格式化 RFC822 日期并支持条数截断', () => {
  assert.equal(escapeXml('a<b>&"\'\u0000c'), 'a&lt;b&gt;&amp;&quot;&apos;c');
  assert.match(toRfc822('2026-12-07'), /GMT$/);

  const xml = renderRssFeed(
    {
      title: '电子科技大学 · 校园通知雷达',
      link: 'https://yang-yin734.github.io/notice-radar-site/',
      feedUrl: 'https://yang-yin734.github.io/notice-radar-site/feeds/uestc.xml',
      description: '测试订阅',
      generatedAt: '2026-12-07T04:15:00.000Z',
    },
    [sample(), sample({ id: 'id-2', title: '第二条' })],
    1,
  );

  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<rss version="2\.0"/);
  assert.match(xml, /<title>关于 &lt;2026&gt; &amp; &quot;测试&quot; 通知<\/title>/);
  assert.match(xml, /截止日期：2026-12-20/);
  assert.ok(!xml.includes('第二条'), 'limit=1 应截断第二条');
});
