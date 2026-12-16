import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderDashboard } from '../src/dashboard.ts';
import { appendHistory, emptyHistory } from '../src/core/history.ts';
import type { Notice } from '../src/types.ts';

/**
 * 应用体验的三条回归线（都是"真机上才看得出来、单测里能钉住"的东西）：
 *
 *   1. 深浅色必须**首帧就正确**（脚本在 <style> 之前），点一下要同步改
 *      class / color-scheme / theme-color 三样 —— 只改 class 的话手机状态栏不跟。
 *   2. 点收藏 / 点标题**不能重建整张列表**（每点一次重建 200 张卡片 = "按了没反应"）。
 *   3. 首次使用要有一句提示，且点过就记住。
 */

const notice = (over: Partial<Notice>): Notice => ({
  id: 'id1', sourceId: 'jwc', sourceName: '教务处·学生事务公告', school: 'uestc',
  title: '关于退课及补选课的通知', url: 'https://www.jwc.uestc.edu.cn/info/abc', date: '2026-09-02', tag: '教管',
  ...over,
});

const render = (): string => {
  const history = emptyHistory();
  appendHistory(history, [notice({ id: 'a' }), notice({ id: 'b', title: '四六级报名' })]);
  return renderDashboard(history);
};

test('体验：深浅色脚本在样式之前，首帧不会先白一下', () => {
  const html = render();
  const script = html.indexOf("localStorage.getItem('notice-radar:theme')");
  // 注意用 `<style>\n`：脚本自己的注释里就写着「放在 <style> 之前」，别匹配到那句
  const style = html.indexOf('<style>\n');
  assert.ok(script > 0, '要有提前读主题的脚本');
  assert.ok(style > script, '这段脚本必须排在样式表之前，否则样式已经按系统色画过一帧了');
  assert.match(html, /html\.style\.colorScheme/, '同步 color-scheme，滚动条/表单控件才跟着变');
});

test('体验：切深浅色时 class、color-scheme、theme-color 三样一起改', () => {
  const html = render();
  assert.match(html, /<meta name="theme-color" id="theme-color"/, 'theme-color 要有 id 才改得到');
  assert.match(html, /function paintTheme\(/, '统一走 paintTheme()');
  assert.match(html, /setAttribute\('content', dark \? '#151311' : '#FBFAF7'\)/, '手机状态栏颜色跟着变');
  assert.match(html, /html\.style\.colorScheme = dark \? 'dark' : 'light'/, 'color-scheme 跟着变');
  assert.match(html, /aria-pressed/, '按钮要能读出当前状态（读屏用户）');
  // 跟随系统时要跟着系统切换，不能等刷新
  assert.match(html, /prefers-color-scheme: dark\)'\)\.addEventListener\('change'/, '系统切换时同步');
});

test('体验：点收藏 / 点标题只改那一张卡片，不重建列表', () => {
  const html = render();
  assert.match(html, /fav\.classList\.toggle\('on', on\)/, '收藏状态就地改');
  assert.match(html, /card\.classList\.add\('read'\)/, '已读状态就地改');
  // 反例：收藏分支里不该出现"独立一行 renderList();"（在"收藏"页取消收藏那种必要重建除外）
  const favHandler = html.slice(html.indexOf("var fav = e.target.closest('[data-fav]')"));
  const head = favHandler.slice(0, favHandler.indexOf('var open ='));
  assert.ok(!/^[ \t]*renderList\(\);/m.test(head), '收藏分支不该整表重建');
  assert.match(head, /state\.filter === 'fav' && !on\) renderList\(\)/, '只有"收藏页取消收藏"才需要重建');
});

test('体验：搜索输入合并成一次重建（90ms），别每个字都重画', () => {
  const html = render();
  assert.match(html, /setTimeout\(function \(\) \{ state\.query = value; renderList\(\); \}, 90\)/, '输入防抖');
});

test('体验：通知页提供常驻选校、搜索和独立排序入口', () => {
  const html = render();
  const tools = html.slice(html.indexOf('<div class="feed-tools">'), html.indexOf('<div class="chips"'));
  assert.match(tools, /id="feed-school"[^>]*data-pick-school/);
  assert.match(tools, /id="q"[^>]*aria-label="搜索通知"/);
  assert.match(tools, /id="order"[^>]*aria-pressed="false"/);
  assert.doesNotMatch(html, /id="tips"|notice-radar:tips/);
});

test('体验：屏幕外卡片跳过布局（content-visibility），后台更新挪到空闲时', () => {
  const html = render();
  assert.match(html, /content-visibility: auto/, '两百张卡片要能跳过屏外渲染');
  assert.match(html, /contain-intrinsic-size/, '给估算高度，滚动条不跳');
  assert.match(html, /requestIdleCallback\(run, \{ timeout: 5000 \}\)/, '静默更新让出主线程');
  assert.match(html, /navigator\.onLine === false/, '离线时不做无意义的拉取');
  assert.ok(!html.includes('setTimeout(function () { refreshFromNetwork(false); }, 800)'), '打开后第 800ms 抢主线程的老逻辑应删掉');
});

test('体验：设置页不再调用已删除的函数（每次点击都抛 ReferenceError）', () => {
  const html = render();
  assert.ok(!html.includes('loadPushState('), 'loadPushState 已在 v0.11.0 删除，别留悬空调用');
  assert.match(html, /if \(view === 'settings'\) checkVersion\(false\);/, '设置页仍然检查版本');
});

test('体验：内联脚本必须能通过语法解析（模板转义吃掉反斜杠会让整页只剩外壳）', () => {
  const html = render();
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(scripts.length >= 2, '应有主题脚本和主脚本');
  for (const code of scripts) assert.doesNotThrow(() => new Function(code));
});

test('体验：栏目 chips 只显示已勾选学院的来源（未勾学院不出现空栏目）', () => {
  const html = render();
  assert.match(html, /if \(inScope\(it\)\) allowed\[it\.sourceId\] = 1;/, '按学校+已勾选学院算允许的来源');
  assert.match(html, /if \(!allowed \|\| allowed\[s\.sourceId\]\) rows\.push/, '未勾选学院的来源不进 chips');
  assert.match(html, /renderUnitChips\(school\); renderSchoolState\(\); renderChips\(\); renderList\(\);/, '勾选变化同步刷新 chips');
});

test('回归：未勾选学院不进主页——学校与学院双对上才显示（2026-12-16 用户质问）', () => {
  const html = render();
  // 根因一：空闲/手动刷新曾用全校汇总 dashboard-data 覆盖已选学校数据，
  // 学院名各校重名（教务处到处都是），别校同名学院冒充已勾选的显示。
  assert.match(html, /if \(state\.school\) return false;/, '全校汇总不许盖掉已选学校数据');
  assert.match(html, /选过学校：刷新的是"那所学校"的数据/, '选了学校就只刷新该校数据');
  assert.match(html, /if \(!state\.school && cached/, '本机缓存的全校汇总同样不许覆盖');
  // 根因二：勾选曾是全局一份，会串到别的学校；现在按学校分别记
  assert.match(html, /notice-radar:units-by-school/, '学院勾选按学校分别记');
  assert.match(html, /function saveUnitsFor\(schoolId, units\)/, '勾选按校保存');

  // 把内联脚本里的 unitOf/inScope 抽出来真跑一遍：勾 A 不勾 B → 只有 A；
  // 别校同名学院（中科大数学科学学院）不许混进电子科大的主页。
  const unitOfSrc = html.match(/function unitOf\(it\) \{[\s\S]*?\n  \}/)?.[0] as string;
  const inScopeSrc = html.match(/function inScope\(it\) \{[\s\S]*?\n  \}/)?.[0] as string;
  const makeInScope = (state: { school: string | null; units: string[] }) =>
    new Function('state', `${unitOfSrc}\n${inScopeSrc}\nreturn inScope;`)(state);
  const items = [
    { id: 'a', school: 'uestc', sourceName: '数学科学学院·通知公告' },
    { id: 'b', school: 'uestc', sourceName: '物理学院·通知公告' },
    { id: 'c', school: 'ustc', sourceName: '数学科学学院·通知公告' },
    { id: 'd', school: 'uestc', sourceName: '教务处·通知公告' },
    { id: 'e', school: 'nuaa', sourceName: '教务处·通知公告' },
  ];
  const picked = makeInScope({ school: 'uestc', units: ['数学科学学院', '教务处'] });
  assert.deepEqual(items.filter(picked).map((it) => it.id), ['a', 'd'], '勾 A 不勾 B，只有 A，别校同名不混入');
  const unpicked = makeInScope({ school: 'uestc', units: ['教务处'] });
  assert.deepEqual(items.filter(unpicked).map((it) => it.id), ['d'], '取消勾选后立即消失');
  const none = makeInScope({ school: 'uestc', units: [] });
  assert.deepEqual(items.filter(none), [], '一个都不勾什么都不显示');
  const legacy = makeInScope({ school: null, units: [] });
  assert.deepEqual(items.filter(legacy).map((it) => it.id), ['a', 'b', 'c', 'd', 'e'], '没选过学校照旧全部显示');
});
