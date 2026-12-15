import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { htmlListAdapter } from '../src/adapters/html-list.ts';
import { jwcAdapter } from '../src/adapters/uestc/jwc.ts';
import { grAdapter } from '../src/adapters/uestc/gr.ts';
import { loadConfig } from '../src/core/config.ts';
import { evaluate } from '../src/core/filter.ts';
import type { SourceConfig } from '../src/core/config.ts';

/**
 * 这些测试跑在**真实页面的快照**上（tests/fixtures/），不碰网络。
 * 网站改版时：先 npm run capture uestc 重抓，再 npm test，
 * 如果这里红了，说明是解析逻辑要改，而不是"网络抽风"，定位成本从半天降到一分钟。
 */

const fixture = (name: string) => fs.readFileSync(path.join('tests', 'fixtures', 'uestc', name), 'utf8');

test('郑州大学生态与环境学院：从公告列表提取标题、日期和原文，过滤名单公示', () => {
  const source = loadConfig('config/schools/zzu.yaml').sources.find(entry => entry.id === 'sthj-notices');
  assert.ok(source?.collectOnly);
  const html = `<ul><li><a href="info/1052/0000.htm">导航</a></li></ul>
    <div class="newlist1"><ul class="list">
      <li><a href="info/1052/2906.htm"><h3>学院学术讲座通知</h3><span>2026-11-18</span></a></li>
      <li><a href="info/1052/2860.htm"><h3>推荐名单公示</h3><span>2026-09-12</span></a></li>
    </ul></div>`;
  const parsed = htmlListAdapter.parse({ school: 'zzu', source, html });
  assert.equal(parsed.length, 2);
  const notices = parsed.filter(item => evaluate(item.title, source.include, source.exclude).pass);
  assert.deepEqual(notices.map(({ title, date, url }) => [title, date, url]), [
    ['学院学术讲座通知', '2026-11-18', 'https://www7.zzu.edu.cn/sthj/info/1052/2906.htm'],
  ]);
});

/**
 * 全国名单扩到 3167 所之后陆续接入的学校的公共断言。
 *
 * 这些站点的列表页模板各不相同（有的把正文摘要塞进 `a`、有的标题被 `...` 截断、
 * 有的日期只在 `time@datetime` 里），所以每条都钉住四件事：
 * 标题完整（不被截断、不是导航项）、链接能补全、日期是 ISO、ID 唯一。
 */
function checkListFixture(
  school: string,
  file: string,
  over: Partial<SourceConfig>,
  opts: { min: number; urlOk: RegExp; maxTruncated?: number; allowNoDates?: boolean; allowShortTitles?: boolean },
) {
  const html = fs.readFileSync(path.join('tests', 'fixtures', school, file), 'utf8');
  const items = htmlListAdapter.parse({
    school,
    html,
    source: source({ id: `${school}-src`, name: '测试源', ...over }),
  });

  assert.ok(items.length >= opts.min, `${school} 条目太少：${items.length}`);
  assert.ok(
    items.every((n) => opts.urlOk.test(n.url)),
    `${school} 链接不对：${items.slice(0, 2).map((n) => n.url).join(', ')}`,
  );
  // 列表页没有日期是正常情况（日期在详情页），配置里就不写 date —— 这类用 allowNoDates 说明
  if (!opts.allowNoDates) assert.ok(items.some((n) => n.date !== null), `${school} 一条日期都没解析出来`);
  assert.ok(
    items.every((n) => n.date === null || /^\d{4}-\d{2}-\d{2}$/.test(n.date)),
    `${school} 日期没归一成 ISO`,
  );
  // 短标题通常是导航项，但站点真有可能发一条两三个字的通知（中国海洋大学就有一条叫"公　示"）
  if (!opts.allowShortTitles) assert.ok(items.every((n) => n.title.length >= 6), `${school} 有标题像导航项（太短）`);
  // 少数站点自己对超长标题截断（HUST 实测 20 条里 1 条），这种照原样收、不猜全文；
  // 但如果大面积截断（模板换了），这里必须红 —— 截断标题会让关键词分级失效。
  const truncated = items.filter((n) => /(\.\.\.|…)\s*$/.test(n.title));
  const allowed = Math.floor(items.length * (opts.maxTruncated ?? 0));
  assert.ok(
    truncated.length <= allowed,
    `${school} 被截断的标题太多（${truncated.length}/${items.length}）：${truncated[0]?.title.slice(0, 60)}`,
  );
  assert.equal(new Set(items.map((n) => n.id)).size, items.length, `${school} 的 ID 必须唯一`);
  return items;
}

const source = (over: Partial<SourceConfig>): SourceConfig =>
  ({ id: 'test', name: '测试源', url: 'https://example.edu.cn/list.htm', adapter: 'html-list', enabled: true, include: [], exclude: [], ...over }) as SourceConfig;

test('教务处适配器：从真实快照解析出带日期和详情链接的通知', () => {
  const html = fixture('jwc-student.html');
  const items = jwcAdapter.parse({ source: source({ id: 'jwc-student', adapter: 'uestc/jwc' }), school: 'uestc', html });

  assert.ok(items.length >= 5, `条目太少：${items.length}`);
  assert.ok(
    items.every((n) => n.title.length > 0 && n.url.startsWith('https://www.jwc.uestc.edu.cn/info/')),
    '每条都该有标题和 /info/ 详情链接',
  );
  assert.ok(items.some((n) => n.date !== null), '至少有一条解析出日期');
  assert.ok(
    items.every((n) => n.date === null || /^\d{4}-\d{2}-\d{2}$/.test(n.date)),
    '日期必须是 ISO 格式',
  );
  assert.ok(items.some((n) => n.tag !== null), '至少有一条带【分类】标签');
  // 同一次解析里不该出现重复 ID，否则去重会失效
  assert.equal(new Set(items.map((n) => n.id)).size, items.length, 'ID 必须唯一');
});

test('教务处适配器：ID 稳定（同一页面解析两次结果一致）', () => {
  const html = fixture('jwc-student.html');
  const ctx = { source: source({ id: 'jwc-student', adapter: 'uestc/jwc' }), school: 'uestc', html };
  const a = jwcAdapter.parse(ctx).map((n) => n.id);
  const b = jwcAdapter.parse(ctx).map((n) => n.id);
  assert.deepEqual(a, b);
});

test('通用 html-list 适配器：新闻网的配置能解析出条目', () => {
  const html = fixture('news-notice.html');
  const items = htmlListAdapter.parse({
    school: 'uestc',
    html,
    source: source({
      id: 'news-notice',
      name: '新闻网·公告',
      baseUrl: 'https://news.uestc.edu.cn',
      selectors: {
        item: 'div.notice_item',
        title: 'a.title',
        link: 'a.title@href',
        date: 'span.date',
        tag: 'span.category',
      },
    }),
  });

  assert.ok(items.length >= 3, `条目太少：${items.length}`);
  assert.ok(
    items.every((n) => n.url.startsWith('https://news.uestc.edu.cn/')),
    '相对链接必须被 baseUrl 补全',
  );
  assert.ok(items.some((n) => n.date !== null), '至少有一条解析出日期');
  assert.ok(
    items.some((n) => n.tag === '学术' || n.tag === '公告'),
    `分类标签要去掉汉字间的排版空格，实际拿到：${items.map((n) => n.tag).join('/')}`,
  );
});

test('通用 html-list 适配器：新闻网学术栏目（CatId=66）能解析出条目', () => {
  const html = fixture('news-academic.html');
  const items = htmlListAdapter.parse({
    school: 'uestc',
    html,
    source: source({
      id: 'news-academic',
      name: '新闻网·学术',
      baseUrl: 'https://news.uestc.edu.cn',
      selectors: {
        item: 'div.notice_item',
        title: 'a.title',
        link: 'a.title@href',
        date: 'span.date',
        tag: 'span.category',
      },
    }),
  });

  assert.ok(items.length >= 3, `条目太少：${items.length}`);
  assert.ok(
    items.every((n) => n.url.startsWith('https://news.uestc.edu.cn/')),
    '相对链接必须被 baseUrl 补全',
  );
  assert.ok(items.some((n) => n.date !== null), '至少有一条解析出日期');
  assert.ok(
    items.some((n) => n.tag === '学术'),
    `学术栏目至少有一条学术分类，实际拿到：${items.map((n) => n.tag).join('/')}`,
  );
  assert.ok(
    items.some((n) => /讲座|论坛|报告|研讨会/.test(n.title)),
    '学术栏目应含讲座/论坛类标题',
  );
});

test('通用 html-list 适配器：选择器语法 `a@attr` 与纯文本都支持', () => {
  const html = `<ul><li><a href="/a.htm" title="属性标题">正文标题</a><span class="d">2026-09-02</span></li></ul>`;
  const items = htmlListAdapter.parse({
    school: 'x',
    html,
    source: source({
      baseUrl: 'https://x.edu.cn',
      selectors: { item: 'li', title: 'a@title', link: 'a@href', date: 'span.d' },
    }),
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, '属性标题');
  assert.equal(items[0].url, 'https://x.edu.cn/a.htm');
  assert.equal(items[0].date, '2026-09-02');
});

test('通用 html-list：西南财经大学教务处列表页（全国名单里新接入的学校）', () => {
  const html = fs.readFileSync(path.join('tests', 'fixtures', 'swufe', 'jwc-tzgg.html'), 'utf8');
  const items = htmlListAdapter.parse({
    school: 'swufe',
    html,
    source: source({
      id: 'jwc-tzgg',
      name: '教务处·通知公告',
      baseUrl: 'https://jwc.swufe.edu.cn/tzgg/60.htm',
      selectors: { item: 'ul li', title: 'a@title', link: 'a@href', date: 'span' },
    }),
  });

  assert.ok(items.length >= 5, `条目太少：${items.length}`);
  assert.ok(
    items.every((n) => n.url.startsWith('https://jwc.swufe.edu.cn/')),
    `相对链接必须被 baseUrl 补全：${items.slice(0, 2).map((n) => n.url).join(', ')}`,
  );
  assert.ok(items.every((n) => n.date === null || /^\d{4}-\d{2}-\d{2}$/.test(n.date)), '日期要归一成 ISO');
  assert.ok(items.some((n) => n.date !== null), '至少有一条解析出日期（原始形如 [2026年06月05日]）');
  assert.ok(items.every((n) => n.title.length >= 6), '标题不该是导航项那种短文本');
  // 列表页把标题写成「...」截断的站点不能直接接：关键词分级与标题展示都会失真
  assert.ok(items.every((n) => !/(\.\.\.|…)\s*$/.test(n.title)), '标题不该以 ... 结尾');
  assert.equal(new Set(items.map((n) => n.id)).size, items.length, 'ID 必须唯一');
});

test('通用 html-list：西安电子科技大学（别把左侧导航当通知）', () => {
  // 这页有两条列表：主列表 13 条（完整标题 + 日期），左侧导航/热点 20+ 条（没日期）。
  // 用裸 `ul li` 会把导航项一起抓进来（实测过），所以配置里写 `.list li` 并且标题取 a@title。
  checkListFixture(
    'xidian',
    'jwc-tzgg.html',
    {
      id: 'jwc-tzgg',
      baseUrl: 'https://jwc.xidian.edu.cn/tzgg.htm',
      selectors: { item: '.list li', title: 'a@title', link: 'a@href', date: 'span' },
    },
    { min: 8, urlOk: /^https:\/\/jwc\.xidian\.edu\.cn\// },
  );
});

test('通用 html-list：华中科技大学（标题取 h2，不能取 a 的文本）', () => {
  // 这页的 <a> 里除了 <h2> 标题还塞了一个隐藏的正文摘要 div.zhai；
  // 取 a 的文本会把摘要一起当标题（实测标题长到 100+ 字），所以标题必须取 h2。
  const items = (() => {
    const html = fs.readFileSync(path.join('tests', 'fixtures', 'hust', 'ugs-tzgg.html'), 'utf8');
    return htmlListAdapter.parse({
      school: 'hust',
      html,
      source: source({
        id: 'ugs-tzgg',
        baseUrl: 'https://ugs.hust.edu.cn/tzgg.htm',
        selectors: { item: '.list li', title: 'h2', link: 'a@href', date: 'span.fr' },
      }),
    });
  })();
  checkListFixture(
    'hust',
    'ugs-tzgg.html',
    {
      id: 'ugs-tzgg',
      baseUrl: 'https://ugs.hust.edu.cn/tzgg.htm',
      selectors: { item: '.list li', title: 'h2', link: 'a@href', date: 'span.fr' },
    },
    // HUST 的列表页自己会对超长标题截断（实测 20 条里 1 条），给它 15% 的容忍度
    { min: 8, urlOk: /^https:\/\/ugs\.hust\.edu\.cn\//, maxTruncated: 0.15 },
  );
  assert.ok(
    items.every((n) => n.title.length <= 60),
    `标题不该带正文摘要：${items[0]?.title.slice(0, 80)}`,
  );
});

test('通用 html-list：中山大学（日期在 time@datetime 属性里）', () => {
  checkListFixture(
    'sysu',
    'jwb-tzgg.html',
    {
      id: 'jwb-tzgg',
      baseUrl: 'https://jwb.sysu.edu.cn/taxonomy/term/105',
      selectors: { item: 'div.newslists', title: '.title a', link: 'a@href', date: 'time@datetime', tag: 'div.tags' },
    },
    // 通知多以公众号文章发布（mp.weixin.qq.com），也有站内详情页 —— 两种都接受
    { min: 8, urlOk: /^https:\/\/(mp\.weixin\.qq\.com|jwb\.sysu\.edu\.cn)\// },
  );
});

test('通用 html-list：天津大学（标题在 h2 里）', () => {
  // 这条同时钉住工具侧的一个坑：选择器探测器一开始只试了 h3、漏了 h2，
  // 于是这页被误判成"导航列表"（拿到的标题是"教学技能提升""教学组织机构"）。补上 h2 才识别对。
  checkListFixture(
    'tju',
    'oaa-tzgg.html',
    {
      id: 'oaa-tzgg',
      baseUrl: 'https://oaa.tju.edu.cn/bszy/tzgg.htm',
      selectors: { item: 'ul li', title: 'h2', link: 'a@href', date: 'span' },
    },
    { min: 8, urlOk: /^https:\/\/(mp\.weixin\.qq\.com|oaa\.tju\.edu\.cn)\// },
  );
});

test('通用 html-list：江南大学（标题取 a@title）', () => {
  checkListFixture(
    'jiangnan',
    'jwc-tzgg.html',
    {
      id: 'jwc-tzgg',
      baseUrl: 'https://jwc.jiangnan.edu.cn/jwgl/tzgg.htm',
      selectors: { item: '.main-list li', title: 'a@title', link: 'a@href', date: 'span' },
    },
    { min: 8, urlOk: /^https:\/\/jwc\.jiangnan\.edu\.cn\// },
  );
});

test('通用 html-list：西安交通大学（栏目页 jxtz2）', () => {
  const items = checkListFixture(
    'xjtu',
    'jwc-jxtz.html',
    {
      id: 'jwc-jxtz',
      baseUrl: 'https://jwc.xjtu.edu.cn/jxxx/jxtz2.htm',
      selectors: { item: '.list li', title: 'a', link: 'a@href', date: 'span' },
    },
    { min: 5, urlOk: /^https:\/\/jwc\.xjtu\.edu\.cn\// },
  );
  // 这页的标题带 [培养方案]/[考试安排] 这类前缀，是站点自己的分类，保留原样
  assert.ok(
    items.some((n) => /^\[[^\]]+\]/.test(n.title)),
    `标题里的栏目前缀应保留：${items[0]?.title.slice(0, 40)}`,
  );
});

test('通用 html-list：西北工业大学（教务部通知公告）', () => {
  checkListFixture(
    'nwpu',
    'jiaowu-tzgg.html',
    {
      id: 'jiaowu-tzgg',
      baseUrl: 'https://jiaowu.nwpu.edu.cn/jxxx1/tzgg.htm',
      selectors: { item: '.list li', title: 'a', link: 'a@href', date: 'span' },
    },
    { min: 8, urlOk: /^https:\/\/jiaowu\.nwpu\.edu\.cn\// },
  );
});

test('通用 html-list：南京大学（容器必须够精确，否则侧栏快捷入口会被当通知）', () => {
  const items = checkListFixture(
    'nju',
    'jw-ggtz.html',
    {
      id: 'jw-ggtz',
      baseUrl: 'https://jw.nju.edu.cn/ggtz/list.htm',
      selectors: { item: '.news_list li', title: '.news_title a@title', link: 'a@href', date: '.news_meta' },
    },
    { min: 8, urlOk: /^https?:\/\/jw\.nju\.edu\.cn\// },
  );
  // 用宽松的 `.list li` 会捞到侧栏"快捷入口"（拔尖计划/创新网站/创业教育）——
  // 这些不是通知，而且会让"这页有没有日期"判断出错（日期其实在 span.news_meta 里）。
  assert.ok(
    items.every((n) => !/^(拔尖计划|创新网站|创业教育)$/.test(n.title)),
    `不该出现侧栏快捷入口：${items.map((n) => n.title).filter((t) => t.length <= 5).join(', ')}`,
  );
  // 标题以【补采】【学生】【2026级新生】这类方括号前缀开头是站点自己的分类，保留原样
  assert.ok(items.some((n) => /^【[^】]+】/.test(n.title)), '标题里的方括号前缀应保留');
});

test('通用 html-list：中国海洋大学（博达 CMS 的 Article_* 类名）', () => {
  checkListFixture(
    'ouc',
    'jwc-tzgg.html',
    {
      id: 'jwc-tzgg',
      baseUrl: 'https://jwc.ouc.edu.cn/6517/list.htm',
      selectors: { item: 'li.list_item', title: '.Article_Title a@title', link: 'a@href', date: '.Article_PublishDate' },
    },
    // 有的条目链接到外国语学院 / web1 等同校其它站点，是站点自己做的聚合，都接受（同一 oucedu.cn 域下）
    { min: 8, urlOk: /^https:\/\/[\w-]+\.ouc\.edu\.cn\//, allowShortTitles: true },
  );
});

test('通用 html-list：厦门大学（教务处首页没有导航入口，直接给列表页）', () => {
  checkListFixture(
    'xmu',
    'jwc-tzgg.html',
    {
      id: 'jwc-tzgg',
      baseUrl: 'https://jwc.xmu.edu.cn/tzgg.htm',
      selectors: { item: '.list li', title: 'a@title', link: 'a@href', date: 'span.date' },
    },
    { min: 8, urlOk: /^https:\/\/jwc\.xmu\.edu\.cn\// },
  );
});

test('通用 html-list：南开大学（日期取不到时用 dateFromLink 从链接里抠）', () => {
  const html = fs.readFileSync(path.join('tests', 'fixtures', 'nankai', 'jwc-tzgg.html'), 'utf8');
  const base = {
    id: 'jwc-tzgg',
    baseUrl: 'https://jwc.nankai.edu.cn/tzgg/list.htm',
  };

  // 只写页面选择器：页面日期解析不出来时，通用链接日期兜底（dateFromUrl）
  // 也能从 /2026/0930/ 取到日期——5709 条无日期存量里这类占大头，不必逐源配 dateFromLink
  const withoutLink = htmlListAdapter.parse({
    school: 'nankai',
    html,
    source: source({ ...base, selectors: { item: 'div.item', title: '.t a', link: 'a@href' } }),
  });
  assert.ok(withoutLink.length >= 5, `条目太少：${withoutLink.length}`);
  assert.ok(withoutLink.every((n) => /^\d{4}-\d{2}-\d{2}$/.test(n.date ?? '')), '链接日期兜底应给出 ISO 日期');

  // 加上 dateFromLink：从 /2026/0930/ 里取到日期
  const withLink = htmlListAdapter.parse({
    school: 'nankai',
    html,
    source: source({
      ...base,
      selectors: { item: 'div.item', title: '.t a', link: 'a@href', dateFromLink: '/(\\d{4})/(\\d{2})(\\d{2})/' },
    }),
  });
  assert.equal(withLink.length, withoutLink.length, '取日期不该改变条目数');
  assert.ok(
    withLink.every((n) => /^\d{4}-\d{2}-\d{2}$/.test(n.date ?? '')),
    `dateFromLink 应给出 ISO 日期：${withLink.map((n) => n.date).slice(0, 3).join(', ')}`,
  );
  // 链接里的 /2026/0930/ 就是 2026-09-30
  assert.equal(withLink[0].date, '2026-09-30', `第一条日期应来自链接：${withLink[0].url}`);
  // 页面上的日期优先：两个都写时以页面为准（这里页面解析不出来，所以还是链接里的）
  assert.equal(new Set(withLink.map((n) => n.id)).size, withLink.length, 'ID 必须唯一');
});

test('通用 html-list：郑州大学（标题取 h3，取 a 文本会带上日期）', () => {
  const items = checkListFixture(
    'zzu',
    'jwc-tzgg.html',
    {
      id: 'jwc-tzgg',
      baseUrl: 'https://www5.zzu.edu.cn/jwc/index/tzgg.htm',
      selectors: { item: '.list li', title: 'h3', link: 'a@href', date: 'span' },
    },
    { min: 8, urlOk: /^https:\/\/www5\.zzu\.edu\.cn\// },
  );
  // 取 a 的文本会把同一行里的日期并进标题（"…的通知 2026-09-30"）
  assert.ok(
    items.every((n) => !/\d{4}-\d{2}-\d{2}\s*$/.test(n.title)),
    `标题末尾不该带日期：${items[0]?.title}`,
  );
});

test('通用 html-list：华东师范大学（博达模板的 .news_title / .news_date）', () => {
  checkListFixture(
    'ecnu',
    'bksy-tzgg.html',
    {
      id: 'bksy-tzgg',
      baseUrl: 'https://bksy.ecnu.edu.cn/tzggwwxsgg/list.htm',
      selectors: { item: 'ul.news_list li', title: '.news_title', link: 'a@href', date: '.news_date' },
    },
    // 条目常指向校内其它站点（交流办 www.jiaoliu、创新办 www.cxcy），同一 ecnu.edu.cn 域下都接受
    { min: 8, urlOk: /^https?:\/\/([\w-]+\.)+ecnu\.edu\.cn\// },
  );
});

test('通用 html-list：北京师范大学（日期取 .text-muted）', () => {
  checkListFixture(
    'bnu',
    'jwb-tzgg.html',
    {
      id: 'jwb-tzgg',
      baseUrl: 'https://jwb.bnu.edu.cn/tzgg/index.htm',
      selectors: { item: '.article-list li', title: 'a span', link: 'a@href', date: '.text-muted' },
    },
    // 校内其它站点（公共外语 ggwy.bnu.edu.cn）都接受；另有一条转的是北京市教委的公告（jw.beijing.gov.cn）
    { min: 8, urlOk: /^https:\/\/(([\w-]+\.)+bnu\.edu\.cn|jw\.beijing\.gov\.cn)\// },
  );
});

test('通用 html-list：湖南大学（容器要精确到 .list1_part，否则 75 个导航项）', () => {
  const items = checkListFixture(
    'hnu',
    'jwc-tzgg.html',
    {
      id: 'jwc-tzgg',
      baseUrl: 'https://jwc.hnu.edu.cn/tzggzhlist.jsp?urltype=tree.TreeTempUrl&wbtreeid=1020',
      selectors: { item: '.list1_part li', title: 'a@title', link: 'a@href', date: '.list1_d' },
    },
    { min: 8, urlOk: /^https:\/\/jwc\.hnu\.edu\.cn\// },
  );
  // 裸 `ul li` 在这页会命中 75 个元素（顶部导航、页脚一堆），容器必须收窄
  assert.ok(items.length < 40, `条目数 ${items.length} 不像是一页通知（是不是又命中导航了）`);
  assert.ok(
    items.every((n) => !/\d{4}-\d{2}-\d{2}\s*$/.test(n.title)),
    `标题末尾不该带日期（取 a 文本就会这样）：${items[0]?.title}`,
  );
});

test('通用 html-list：南京农业大学（日期在 .news_meta）', () => {
  checkListFixture(
    'njau',
    'aao-tzgg.html',
    {
      id: 'aao-tzgg',
      baseUrl: 'https://aao.njau.edu.cn/tzgg.htm',
      selectors: { item: 'li.news', title: '.news_title a@title', link: 'a@href', date: '.news_meta' },
    },
    // 有的条目指向校内其它栏目（info/1145 等），同一域名下都接受
    { min: 8, urlOk: /^https:\/\/aao\.njau\.edu\.cn\// },
  );
});

test('通用 html-list：上海财经大学（博达 CMS 的 Article_PublishDate）', () => {
  checkListFixture(
    'shufe',
    'jwc-tzgg.html',
    {
      id: 'jwc-tzgg',
      baseUrl: 'https://jwc.sufe.edu.cn/5128/list.htm',
      selectors: { item: 'li.list_item', title: '.Article_Title a@title', link: 'a@href', date: '.Article_PublishDate' },
    },
    { min: 8, urlOk: /^https:\/\/jwc\.sufe\.edu\.cn\// },
  );
});

test('通用 html-list：四川大学（标题取 div.text p；超长标题会被站点截断）', () => {
  const items = checkListFixture(
    'scu',
    'jwc-tzgg.html',
    {
      id: 'jwc-tzgg',
      baseUrl: 'https://jwc.scu.edu.cn/tzgg.htm',
      selectors: { item: '.tz-list li', title: 'div.text p', link: 'a@href', date: '.date' },
    },
    // 站点自己对超长标题截断（实测 12 条里 4 条以 ... 结尾，多是选派/访学类长标题）；
    // 列表页里没有完整标题可取，collectOnly 期间先照原样收，等有详情页标题回填再收紧。
    { min: 8, urlOk: /^https:\/\/jwc\.scu\.edu\.cn\//, maxTruncated: 0.34 },
  );
  assert.ok(
    items.every((n) => !n.title.includes('查看详情') && !/^\d{1,2}\/\d{1,2}/.test(n.title)),
    `标题不该混进日期或「查看详情」（标题要取 div.text p，不是 a）：${items[0]?.title}`,
  );
});

test('通用 html-list：同济大学（标题取 p.li-tt-title；日期是"日 年.月"两块拼的）', () => {
  const items = checkListFixture(
    'tongji',
    'jwc-tzgg.html',
    {
      id: 'jwc-tzgg',
      baseUrl: 'https://jwc.tongji.edu.cn',
      selectors: { item: 'div.wcts-a0018 li', title: 'p.li-tt-title', link: 'a@href', date: '.li-data' },
    },
    { min: 6, urlOk: /^https:\/\/jwc\.tongji\.edu\.cn\// },
  );
  assert.ok(
    items.every((n) => n.title.length < 80 && !n.title.includes('为树立')),
    `标题不该混进摘要（标题要取 p.li-tt-title，不是 a）：${items[0]?.title.slice(0, 60)}`,
  );
});

test('通用 html-list：山东大学（标题取 .txt h5；超长标题会被站点截断）', () => {
  checkListFixture(
    'sdu',
    'bkjx-tzgg.html',
    {
      id: 'bkjx-tzgg',
      baseUrl: 'https://www.bkjx.sdu.edu.cn',
      selectors: { item: 'div.nynotice ul li', title: '.txt h5', link: 'a@href', date: '.time' },
    },
    // 链接有站内 content.jsp 也有站外绝对地址（www.epe.sdu.edu.cn），都算对；
    // 站点自己截断 2/15 条超长标题，照原样收。
    { min: 10, urlOk: /^https?:\/\/([a-z]+\.)*sdu\.edu\.cn\//, maxTruncated: 0.14 },
  );
});

test('通用 html-list：西南大学（条目是 div.article-list-item，不是 li）', () => {
  checkListFixture(
    'swu',
    'ugs-tzgg.html',
    {
      id: 'ugs-tzgg',
      baseUrl: 'https://ugs.swu.edu.cn',
      selectors: {
        item: 'div.article-list-item',
        title: 'a.article-list-title',
        link: 'a.article-list-title@href',
        date: 'div.article-list-date',
      },
    },
    { min: 8, urlOk: /^https:\/\/ugs\.swu\.edu\.cn\// },
  );
});

test('通用 html-list：中国科学技术大学（教学类通知子栏目；条目是 tr.light）', () => {
  checkListFixture(
    'ustc',
    'tzgg-jxl.html',
    {
      id: 'tzgg-jxl',
      baseUrl: 'https://www.ustc.edu.cn/tzgg',
      selectors: { item: 'tr.light', title: 'a@title', link: 'a@href', date: 'td:last-child' },
    },
    // tzgg.htm 本身是 5 个子栏目的索引，这里只接教学类通知；
    // 标题取 a@title：可见文本对长标题会截断（9/30 条），title 属性里是完整标题。
    // 有一条转到 young.ustc.edu.cn（团委青年网），是正常的外链通知。
    { min: 20, urlOk: /^https?:\/\/([a-z]+\.)*ustc\.edu\.cn\// },
  );
});

test('通用 html-list：合肥工业大学（条目本身就是 a；link 用 @href 取本元素属性）', () => {
  const items = checkListFixture(
    'hfut',
    'jwc-tzgg.html',
    {
      id: 'jwc-tzgg',
      baseUrl: 'https://jwc.hfut.edu.cn',
      selectors: { item: 'a.l1-mes--item', title: '.l1-mes--title', link: '@href', date: '.l1-mes--date' },
    },
    // 源是首页轮播（列表页 tzgg/jyxml.htm 是 JS 填充的）；27 条无重复。
    // 这个测试同时证明 pick 支持 "@href"：如果取不到本元素 href，链接会回退到
    // source.url（example.edu.cn），urlOk 就会红。
    { min: 20, urlOk: /^https:\/\/jwc\.hfut\.edu\.cn\// },
  );
  assert.ok(items.every((n) => n.url.startsWith('https://jwc.hfut.edu.cn/')), '链接必须解析到站内详情页');
});

test('通用 html-list：南京航空航天大学（首页静态通知块；日期是"月-日 年"）', () => {
  checkListFixture(
    'nuaa',
    'aao-tzgg.html',
    {
      id: 'aao-tzgg',
      baseUrl: 'https://aao.nuaa.edu.cn',
      selectors: {
        item: 'div.notice-list',
        title: '.title-gg-inner a',
        link: '.title-gg-inner a@href',
        date: '.date',
      },
    },
    { min: 10, urlOk: /^https:\/\/aao\.nuaa\.edu\.cn\// },
  );
});

test('通用 html-list：东北大学（列表页是 tzgg_9405/list.htm；标题取 a span）', () => {
  const items = checkListFixture(
    'neu',
    'aao-tzgg.html',
    {
      id: 'aao-tzgg',
      baseUrl: 'https://aao.neu.edu.cn',
      selectors: { item: 'ul.jx_ul li', title: 'a span', link: 'a@href', date: 'span.da_span2' },
    },
    { min: 8, urlOk: /^https:\/\/aao\.neu\.edu\.cn\// },
  );
  assert.ok(
    items.every((n) => !n.title.includes('[') && !/\d{4}-\d{2}-\d{2}/.test(n.title)),
    `标题不该混进日期（标题要取 a span，不是 a）：${items[0]?.title}`,
  );
});

test('研究生院适配器：只认详情页链接，避免把导航项当成通知', () => {
  const html = fixture('gr-notice.html');
  const items = grAdapter.parse({ source: source({ id: 'gr-notice', adapter: 'uestc/gr' }), school: 'uestc', html });

  assert.ok(items.length >= 3, `条目太少：${items.length}`);
  assert.ok(
    items.every((n) => /^https:\/\/gr\.uestc\.edu\.cn\/[a-z]+\/\d+\/\d+$/.test(n.url)),
    '每条都该是 /栏目/分类/ID 形式的详情链接',
  );
  assert.equal(new Set(items.map((n) => n.url)).size, items.length, '同一页里链接不该重复');
});

test('数学科学学院：渲染后的真实 DOM 能解析出带日期和详情链接的通知', () => {
  // 这个 fixture 是用真浏览器（可见窗口）渲染后保存的 —— 学院站点拦无头浏览器，
  // 所以它的快照只能这样抓，见 README「合规与边界」。
  const html = fixture('math-jwgg.html');
  const items = htmlListAdapter.parse({
    school: 'uestc',
    html,
    source: source({
      id: 'math-jwgg',
      name: '数学科学学院·教务公告',
      baseUrl: 'https://www.math.uestc.edu.cn/tzgg1/jwgg.htm',
      selectors: { item: 'div.ArticleList table tr', title: 'td.fw_t a@title', link: 'td.fw_t a@href', date: 'td.fw_s' },
    }),
  });

  assert.ok(items.length >= 8, `条目太少：${items.length}`);
  // ../info/1043/10200.htm 这种相对链接必须按页面地址解析成绝对链接
  assert.ok(
    items.every((n) => n.url.startsWith('https://www.math.uestc.edu.cn/info/')),
    `链接解析错误：${items.slice(0, 2).map((n) => n.url).join(', ')}`,
  );
  assert.ok(
    items.every((n) => n.date === null || /^\d{4}-\d{2}-\d{2}$/.test(n.date)),
    '日期必须被归一成 ISO 格式（原始形如 [2026-09-03 09:23:37]）',
  );
  assert.ok(items.some((n) => n.date !== null), '至少有一条解析出日期');
  assert.ok(items.some((n) => n.title.includes('推免')), '应包含推免相关通知');
  assert.equal(new Set(items.map((n) => n.id)).size, items.length, 'ID 必须唯一');
});
