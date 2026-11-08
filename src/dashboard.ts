import type { History } from './core/history.ts';
import { countBySource } from './core/history.ts';

/**
 * 把历史归档渲染成一个**移动优先的 Web 应用**（PWA）。
 *
 * 设计要点：
 *   - 手机是主场景：底部标签栏、大点击区、安全区适配、跟随系统的深色模式
 *   - 电脑上是**居中窄栏**（760px）：通知流通常每天一两条，两列会浪费一半宽度、也不利于读长标题
 *   - 数据内嵌进页面（首屏立刻可用、可离线），另可用"刷新"拉 dashboard-data.json 取最新
 *   - 收藏 / 已读只存本机 localStorage，不上传任何数据
 *   - 零依赖：内联 CSS + 原生 JS，不引 CDN；配 manifest + service worker 可"添加到主屏幕"
 */

export interface DashboardOptions {
  title?: string;
  /** 内嵌（首屏用）最多多少条 —— 归档文件里保留更多 */
  maxItems?: number;
  generatedAt?: string;
  repoUrl?: string;
  /** 点"刷新"时拉的数据接口路径 */
  dataPath?: string;
  /** Android 安装包（APK）下载地址 —— 指向滚动 Release，链接固定不变 */
  apkUrl?: string;
  /** 应用版本（构建时写入；用来判断线上有没有更新版本） */
  version?: string;
  /** 版本清单路径（网络优先，实时反映线上版本） */
  versionFile?: string;
  /** 数据源候选（按顺序尝试）。APK 里内置数据永远可用，网络只是"锦上添花"：
   *  github.io 在国内经常打不开，所以默认把 CDN 镜像排在前面。 */
  dataUrls?: string[];
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

const escapeHtml = (input: string): string => input.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);

/** 内嵌到 <script> 里的 JSON 必须转义 `<`：否则标题里出现 </script> 就能逃出去 */
const escapeJsonForScript = (value: unknown): string => JSON.stringify(value).replace(/</g, '\\u003c');

export function renderDashboard(history: History, options: DashboardOptions = {}): string {
  const {
    title = '校园通知雷达',
    maxItems = 800,
    generatedAt = new Date().toISOString(),
    repoUrl = 'https://github.com/Yang-Yin734/notice-radar-site',
    dataPath = 'dashboard-data.json',
    apkUrl = 'https://yang-yin734.github.io/notice-radar-site/notice-radar.apk',
    version = '0.0.0',
    versionFile = 'version.json',
    dataUrls = [
      // 国内访问 github.io 经常不通，所以 CDN 镜像排在前面；全失败就用内置/缓存数据
      'https://cdn.jsdelivr.net/gh/Yang-Yin734/notice-radar@main/docs/dashboard-data.json',
      'https://cdn.statically.io/gh/Yang-Yin734/notice-radar/main/docs/dashboard-data.json',
      'https://raw.githack.com/Yang-Yin734/notice-radar/main/docs/dashboard-data.json',
      'https://yang-yin734.github.io/notice-radar-site/dashboard-data.json',
    ],
  } = options;

  const bootstrap = {
    generatedAt,
    title,
    repoUrl,
    dataPath,
    apkUrl,
    version,
    versionFile,
    dataUrls,
    total: history.items.length,
    bySource: countBySource(history),
    items: history.items.slice(0, maxItems),
  };

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escapeHtml(title)}</title>
<meta name="description" content="高校官网通知的自动归档与检索：notice-radar 定时抓取，手机上可添加到主屏幕当应用用。">
<meta name="theme-color" id="theme-color" content="#FBFAF7">
<meta name="color-scheme" content="light dark">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="${escapeHtml(title)}">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="favicon-32.png">
<link rel="icon" type="image/png" sizes="192x192" href="icon-192.png">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<script>
  // 首帧就把深浅色定下来（早于样式表与正文）：否则深色用户每次打开都先闪一下白。
  // 这段必须内联、必须放在 <style> 之前，不能用 defer。
  (function () {
    var mode = null;
    try { mode = JSON.parse(localStorage.getItem('notice-radar:theme') || '[]')[0]; } catch (e) {}
    var html = document.documentElement;
    if (mode === 'dark' || mode === 'light') html.className = mode;
    var dark = mode === 'dark' || (mode !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    html.style.colorScheme = dark ? 'dark' : 'light';
  })();
</script>
<style>
  /* 色板与 Android 端 ui/Tokens.kt 同源：纸感底色 + 朱红点缀，深浅两套。
     --bar 是 --sunken 的旧别名，历史样式里还在用，保留避免大改。 */
  :root {
    --bg:#FBFAF7; --card:#FFFFFF; --sunken:#F2EDE5; --ink:#1A1A1A; --ink2:#3F3F3F;
    --muted:#6E6A63; --line:#E7E2D8; --accent:#B23A2E; --bar:#F2EDE5;
    --tag-exam:#A63D2F; --tag-teach:#2F5D7C; --tag-student:#3F6B4A;
    --tag-practice:#5E5680; --tag-academic:#2F6F6B; --tag-other:#6E6A63;
  }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#151311; --card:#1D1A17; --sunken:#231F1B; --ink:#EDE9E2; --ink2:#C9C4BA;
      --muted:#9A948A; --line:#2C2822; --accent:#D9614F; --bar:#231F1B;
      --tag-exam:#D97A6B; --tag-teach:#7BA7C4; --tag-student:#7FB08C;
      --tag-practice:#9C93BE; --tag-academic:#6FB3AE; --tag-other:#9A948A; }
  }
  html.dark { --bg:#151311; --card:#1D1A17; --sunken:#231F1B; --ink:#EDE9E2; --ink2:#C9C4BA;
    --muted:#9A948A; --line:#2C2822; --accent:#D9614F; --bar:#231F1B;
    --tag-exam:#D97A6B; --tag-teach:#7BA7C4; --tag-student:#7FB08C;
    --tag-practice:#9C93BE; --tag-academic:#6FB3AE; --tag-other:#9A948A; }
  html.light { --bg:#FBFAF7; --card:#FFFFFF; --sunken:#F2EDE5; --ink:#1A1A1A; --ink2:#3F3F3F;
    --muted:#6E6A63; --line:#E7E2D8; --accent:#B23A2E; --bar:#F2EDE5;
    --tag-exam:#A63D2F; --tag-teach:#2F5D7C; --tag-student:#3F6B4A;
    --tag-practice:#5E5680; --tag-academic:#2F6F6B; --tag-other:#6E6A63; }

  * { box-sizing:border-box; -webkit-tap-highlight-color:transparent; }
  html, body { max-width:100%; overflow-x:hidden; }
  body { margin:0; background:var(--bg); color:var(--ink);
    /* 系统 UI 字体优先：Windows/macOS/Android 各用平台自带字体，
       以前 "Microsoft YaHei" 打头会让整站无论在哪台机器都长得像办公软件 */
    font-family:system-ui,-apple-system,"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif;
    -webkit-font-smoothing:antialiased;
    padding-bottom:calc(66px + env(safe-area-inset-bottom)); }

  .topbar { position:sticky; top:0; z-index:20; display:flex; align-items:center; gap:9px;
    padding:calc(10px + env(safe-area-inset-top)) 14px 10px;
    background:var(--card); border-bottom:1px solid var(--line); }
  .brand { font-weight:700; font-size:17px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
  .pill { font-size:11px; color:var(--muted); background:var(--bar); padding:3px 9px; border-radius:999px;
    white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .grow { flex:1 1 auto; min-width:0; }
  .iconbtn { border:1px solid var(--line); background:var(--card); color:var(--ink); white-space:nowrap;
    border-radius:10px; padding:7px 11px; font-size:13px; cursor:pointer;
    display:inline-flex; align-items:center; justify-content:center; gap:5px; }
  .iconbtn:active { transform:scale(.97); }
  /* 窄屏顶栏放不下时收起统计药丸（未读数在标签栏也有），保证品牌与按钮不折行 */
  @media (max-width:440px) { .pill { display:none; } }

  main { max-width:760px; margin:0 auto; padding:12px 12px 20px; }
  .view[hidden] { display:none; }

  /* 安装横幅：只在 Android 上出现，可关掉（选择记在本机） */
  .installbanner { display:flex; align-items:center; gap:10px; margin-bottom:10px; padding:11px 13px;
    border-radius:10px; background:var(--card); border:1px solid var(--line); color:var(--ink); }
  .installbanner[hidden] { display:none; }
  .installbanner .ib-text { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
  .installbanner .ib-text b { font-size:14px; }
  .installbanner .ib-text span { font-size:11px; color:var(--muted); }
  .ib-close { border:none; background:transparent; color:var(--muted); font-size:14px; cursor:pointer; padding:6px; }
  .btn { display:inline-block; text-decoration:none; border:none; cursor:pointer; font-size:13px;
    padding:9px 16px; border-radius:10px; white-space:nowrap; }
  .btn.primary { background:var(--accent); color:#fff; font-weight:600; }
  .btn.big { display:block; text-align:center; font-size:15px; padding:14px; margin:12px 0 8px; }

  .controls { display:flex; gap:8px; margin-bottom:10px; min-width:0; }
  /* min-width:0 是关键：flex 子项默认 min-width:auto，输入框的固有宽度会把整页撑出屏幕 */
  #q { flex:1; min-width:0; padding:11px 13px; border:1px solid var(--line); border-radius:12px; font-size:15px;
    background:var(--card); color:var(--ink); }
  #q:focus { outline:2px solid var(--accent); outline-offset:-1px; border-color:var(--accent); }
  .chips { display:flex; gap:16px; overflow-x:auto; padding:2px 1px 0;
    border-bottom:1px solid var(--line); margin-bottom:10px; }
  .chips::-webkit-scrollbar { display:none; }
  /* 来源筛选从"实心黑药丸"改成下划线式文字标签：状态靠下划线表达，不需要每颗都画一个框 */
  .chip { flex:0 0 auto; border:none; background:transparent; color:var(--muted);
    border-radius:0; padding:7px 1px 9px; font-size:13px; cursor:pointer; white-space:nowrap;
    border-bottom:2px solid transparent; margin-bottom:-1px; }
  .chip.active { color:var(--ink); border-bottom-color:var(--accent); font-weight:600; }
  .chip b { font-weight:400; opacity:.6; margin-left:4px; font-variant-numeric:tabular-nums; }

  section.group h2 { font-size:13px; margin:16px 2px 8px; color:var(--muted); font-weight:600;
    display:flex; align-items:center; gap:8px; }
  section.group h2 .n { font-size:11px; background:var(--bar); padding:1px 8px; border-radius:999px; }
  .list { display:grid; gap:8px; }

  /* 卡片：去掉 box-shadow 改 1px 描边 —— 阴影叠在浅底上会糊出一圈"浮起感"，书页不该浮起来 */
  .item { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:12px 13px;
    position:relative; min-width:0; display:flex; flex-direction:column; gap:6px; }
  .item.unread::before { content:""; position:absolute; left:-1px; top:10px; bottom:10px; width:2px;
    border-radius:0 2px 2px 0; background:var(--accent); }
  .item.read { opacity:.7; }
  .meta { display:flex; align-items:center; gap:8px; font-size:11px; color:var(--muted); padding-right:34px; min-width:0; }
  .meta .from { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
  .title { color:var(--ink); text-decoration:none; font-size:15px; line-height:1.5; padding-right:34px;
    overflow-wrap:anywhere; }
  /* 标签：白字压彩色块太吵，改成同色描边 + 同色文字，一行里有五个也不打架 */
  .tag { display:inline-block; font-size:11px; line-height:1.5; padding:0 5px; margin-right:6px;
    border-radius:4px; color:var(--c); border:1px solid var(--c); background:transparent; }
  /* 截止日期角标：7 天内转强调色，过期的灰掉（只留 7 天缓冲，再久就不显示了） */
  .due { margin-left:auto; font-size:11px; color:var(--muted); white-space:nowrap;
    font-variant-numeric:tabular-nums; }
  .due.urgent { color:var(--accent); font-weight:600; }
  .due.over { opacity:.6; }
  .star { position:absolute; right:4px; bottom:4px; border:none; background:transparent; color:var(--muted);
    cursor:pointer; opacity:.55; padding:6px; display:flex; }
  .star svg { width:17px; height:17px; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linejoin:round; }
  .star.on { opacity:1; color:var(--accent); }
  .star.on svg { fill:currentColor; }

  .card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:16px; }
  .card h3 { margin:0 0 12px; font-size:13px; color:var(--muted); font-weight:600; }
  .card + .card { margin-top:12px; }
  .trend { display:flex; align-items:flex-end; gap:5px; height:80px; }
  .trend .bar { flex:1; display:flex; flex-direction:column; justify-content:flex-end; align-items:center; height:100%; }
  .trend .bar span { width:100%; background:var(--accent); opacity:.88; border-radius:2px 2px 0 0; min-height:2px; }
  .trend .bar em { font-style:normal; font-size:10px; color:var(--muted); margin-top:4px; }
  .src { display:flex; align-items:center; gap:10px; margin:7px 0; font-size:13px; }
  .src-name { flex:0 0 44%; color:var(--muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
  .src-bar { flex:1; background:var(--bar); border-radius:999px; height:9px; overflow:hidden; }
  .src-bar i { display:block; height:100%; background:var(--ink2); }
  .src b { flex:0 0 30px; text-align:right; font-variant-numeric:tabular-nums; }
  .about p { font-size:13px; line-height:1.85; color:var(--muted); margin:0 0 10px; }
  .about a { color:var(--accent); }
  .kbd { background:var(--bar); border-radius:6px; padding:1px 7px; font-size:13px; color:var(--ink); }
  .empty { text-align:center; color:var(--muted); font-size:13px; padding:34px 10px; }

  /* 设置页 */
  .card h3 { margin:0 0 10px; }
  .view > .card { margin-bottom:12px; }
  .row { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
  .row-main { flex:1; min-width:0; display:flex; flex-direction:column; gap:3px; }
  .row-main b { font-size:15px; }
  .row-main span { font-size:11px; color:var(--muted); }
  .hint { font-size:13px; color:var(--muted); line-height:1.75; margin:8px 0 0; }
  .hint a { color:var(--accent); }
  .btn.ghost { background:transparent; border:1px solid var(--line); color:var(--ink); }
  .setup { margin-top:12px; }
  .setup summary { font-size:13px; color:var(--accent); cursor:pointer; }
  .setup input { flex:1; min-width:150px; padding:9px 12px; border:1px solid var(--line); border-radius:10px;
    font-size:13px; background:var(--bg); color:var(--ink); }
  .switch { flex:0 0 auto; width:52px; height:30px; border-radius:999px; border:1px solid var(--line);
    background:var(--bar); position:relative; cursor:pointer; transition:background .18s; padding:0; }
  .switch i { position:absolute; top:3px; left:3px; width:22px; height:22px; border-radius:50%;
    background:#fff; box-shadow:0 1px 3px rgba(0,0,0,.25); transition:left .18s; }
  .switch.on { background:var(--accent); border-color:transparent; }
  .switch.on i { left:26px; }
  .switch:disabled { opacity:.45; cursor:not-allowed; }
  .stats-grid { display:grid; grid-template-columns:repeat(2,1fr); gap:10px; }
  .stats-grid > div { background:var(--bar); border-radius:10px; padding:10px 12px; }
  .stats-grid b { display:block; font-size:24px; line-height:1.25; font-variant-numeric:tabular-nums; }
  .stats-grid span { font-size:11px; color:var(--muted); }
  @media (min-width:600px) { .stats-grid { grid-template-columns:repeat(3,1fr); } }

  .tabbar { position:fixed; left:0; right:0; bottom:0; z-index:30; display:flex;
    background:var(--card); border-top:1px solid var(--line); padding-bottom:env(safe-area-inset-bottom);
    /* 关键：始终 fixed 覆盖在视口底部，进来就能点，不用滚到页面最下端 */
    }
  .tabbar button { flex:1; border:none; background:transparent; color:var(--muted); font-size:12px;
    padding:9px 2px 10px; cursor:pointer; display:flex; flex-direction:column; align-items:center; gap:3px;
    white-space:nowrap; }
  /* 底栏图标与 Android 端 res/drawable/ic_notice|ic_star_outline|ic_chart|ic_settings 同路径、
     同笔触（24 视框 / 1.6 描边 / 圆头圆角）。原先 5px 小圆点只是占位，看不出这一栏在讲什么 */
  .tabbar button .tab-icon { width:20px; height:20px; fill:none; stroke:currentColor; stroke-width:1.6;
    stroke-linecap:round; stroke-linejoin:round; }
  .tabbar button.active { color:var(--accent); }
  .tab-icon-wrap { position:relative; display:inline-flex; }
  .tabbar .badge { font-size:10px; background:var(--accent); color:#fff; border-radius:999px; padding:0 5px;
    position:absolute; top:-5px; left:calc(100% - 5px); line-height:1.5; }

  .toast { position:fixed; left:50%; transform:translateX(-50%); bottom:calc(80px + env(safe-area-inset-bottom));
    background:var(--ink); color:var(--bg); font-size:13px; padding:9px 15px; border-radius:8px;
    opacity:0; pointer-events:none; transition:opacity .25s; z-index:40; }
  .toast.show { opacity:.95; }

  @media (min-width:760px) {
    main { padding:16px 20px 28px; }
  }
  @media (min-width:700px) {
    /* 宽屏也固定在底部，只是收成居中的悬浮胶囊：
       之前这里是 position:static，而 nav 在 DOM 里位于 main 之后 ——
       结果标签栏掉到页面内容最底部，必须滚到最后才能点（用户反馈） */
    body { padding-bottom:84px; }
    .tabbar { left:50%; right:auto; transform:translateX(-50%); width:fit-content; bottom:16px;
      border:1px solid var(--line); border-radius:999px; overflow:hidden;
      padding-bottom:0; box-shadow:0 8px 24px rgba(16,24,40,.16); }
    .tabbar button { padding:9px 22px; flex-direction:row; gap:8px; }
    /* 宽屏改成横排后，未读数回到文字后面内联，不再浮在图标角上 */
    .tabbar .badge { position:static; left:auto; top:auto; margin-left:2px; }
    .toast { bottom:96px; }
  }

  /* ---------- 手感优化 ---------- */
  /* 两三百张卡片一次性建 DOM：屏幕外的直接跳过布局与绘制，滚到才计算。
     contain-intrinsic-size 给一个估算高度，滚动条不会因为"算完发现更高"而乱跳。 */
  .item { content-visibility: auto; contain-intrinsic-size: auto 92px; }
  .item, .chip, .iconbtn, .tabbar button, .btn {
    transition: transform .12s ease, opacity .12s ease, background-color .12s ease;
  }
  .item:active, .chip:active { transform: scale(.994); }
  .iconbtn:active, .tabbar button:active, .btn:active { transform: scale(.94); }
  .tips { display:flex; flex-wrap:wrap; align-items:center; gap:4px 8px; margin:0 0 10px;
    font-size:13px; line-height:1.7; color:var(--muted); }
  .tips b { color:var(--ink); font-weight:600; }
  .tips code { background:var(--bar); border-radius:6px; padding:1px 6px; font-size:12px; color:var(--ink); }
  .tips .sep { opacity:.5; }
  .tips button { margin-left:auto; background:none; border:0; color:var(--muted); font-size:12px;
    padding:4px 6px; cursor:pointer; border-radius:6px; }
  .tips button:hover { background:var(--bar); color:var(--ink); }
</style>
</head>
<body>

<header class="topbar">
  <span class="brand">${escapeHtml(title)}</span>
  <span class="pill" id="pill">…</span>
  <span class="grow"></span>
  <button class="iconbtn" id="theme" title="切换深浅色">◐</button>
  <button class="iconbtn" id="refresh" title="拉取最新数据">刷新</button>
</header>

<main>
  <section class="view" id="view-list">
    <div class="installbanner" id="install-banner" hidden>
      <div class="ib-text"><b id="install-title">装成手机应用更方便</b><span id="install-desc">下载安装包后不用每次找浏览器</span></div>
      <a class="btn primary" id="apk-download-top" href="${escapeHtml(apkUrl)}">下载 APK</a>
      <button class="ib-close" id="apk-dismiss" aria-label="不再提示">✕</button>
    </div>
    <div class="controls"><input id="q" type="search" placeholder="搜索标题，例如：退课 / 四六级 / 推免" enterkeyhint="search"></div>
    <div class="chips" id="chips"></div>
    <div class="tips" id="tips" hidden>
      <b>第一次用？</b>
      <span>搜关键词，比如 <code>退课</code>、<code>四六级</code></span>
      <span class="sep">·</span>
      <span>点上面按钮按来源筛</span>
      <span class="sep">·</span>
      <span>点星标收藏，设置里只看已接入的学校</span>
      <button id="tips-close" type="button">知道了</button>
    </div>
    <details id="source-health" class="card" hidden></details>
    <div id="list"></div>
  </section>

  <section class="view" id="view-stats" hidden>
    <div class="card">
      <h3>总览</h3>
      <div class="stats-grid" id="stats-overview"></div>
    </div>
    <div class="card">
      <h3>最近 14 天发现量</h3>
      <div class="trend" id="trend"></div>
    </div>
    <div class="card">
      <h3>按来源</h3>
      <div id="sources"></div>
    </div>
    <div class="card">
      <h3>按标签</h3>
      <div id="tags"></div>
    </div>
    <div class="card">
      <h3>星期分布（学校习惯哪天发通知）</h3>
      <div class="trend" id="weekdays"></div>
    </div>
  </section>

  <section class="view" id="view-settings" hidden>
    <div class="card" id="school-card">
      <h3>学校 / 学院</h3>
      <div class="row">
        <div class="row-main">
          <b id="school-state">未选择（正在显示默认学校）</b>
          <span id="school-hint">点右侧按钮搜索并切换学校，再勾选你关心的学院</span>
        </div>
        <button class="iconbtn" id="school-pick">选择</button>
      </div>
      <div id="school-picker" hidden>
        <input id="school-search" placeholder="搜索学校：校名 / 省份 / 城市（如 成都、电子科技）" autocomplete="off">
        <div id="school-count" class="hint" style="margin:6px 0 2px"></div>
        <div id="unit-box" hidden>
          <div class="row">
            <div class="row-main"><b id="unit-title">学院 / 栏目</b><span>默认全不选，勾选你关心的（可多选）</span></div>
            <button class="iconbtn" id="unit-all">全选</button>
            <button class="iconbtn" id="unit-none">全不选</button>
          </div>
          <div id="unit-list"></div>
        </div>
        <div id="school-list"></div>
        <p id="school-note" class="hint"></p>
      </div>
    </div>
    <div class="card">
      <h3>版本</h3>
      <div class="row">
        <div class="row-main"><b id="ver-state">当前页面 v${escapeHtml(version)}</b><span id="ver-hint">网页版始终跟随 GitHub 上的最新构建</span></div>
        <button class="btn" id="check-update">查看线上版本</button>
      </div>
      <p class="hint">网页版**不需要手动更新**：页面与数据都直接从线上取最新（Service Worker 对外壳走网络优先，
        新版本自动接管）。这里只是给你看当前版本。</p>
      <p class="hint" id="data-info">数据来源：内置数据</p>
    </div>

    <div class="card">
      <h3>安装到手机</h3>
      <a class="btn primary big" href="${escapeHtml(apkUrl)}" id="apk-download-about">⬇ 下载 Android 安装包（APK）</a>
      <p class="hint"><b>Android：</b>下载后按提示安装（首次需允许「安装未知来源应用」）。安装包里已包含界面与当前数据，
        <b>打开不需要联网、也不会跳浏览器</b>；联网时会自动尝试镜像刷新最新通知。</p>
      <p class="hint"><b>iPhone / iPad：</b>用 <b>Safari</b> 打开本页 → 点底部 <span class="kbd">分享</span> →
        <span class="kbd">添加到主屏幕</span>。iOS 不允许像 Android 那样直接装安装包（必须有 Apple 开发者账号签名），
        「添加到主屏幕」就是苹果官方给网页应用的安装方式：同样有独立图标、全屏显示、可离线。</p>
    </div>

    <div class="card">
      <h3>本机数据</h3>
      <p class="hint">收藏与已读只存在这台设备（localStorage），不会上传。</p>
      <div class="row">
        <button class="btn ghost" id="clear-read">清除已读标记</button>
        <button class="btn ghost" id="clear-fav">清除收藏</button>
      </div>
    </div>

    <div class="card about">
      <h3>关于</h3>
      <p>它把学校官网的通知自动抓下来、按关键词过滤、归档成可检索的列表 —— <b>只抓公开页面，不登录、不存储个人信息</b>。</p>
      <p>数据由 <a href="${escapeHtml(repoUrl)}">notice-radar</a> 定时抓取并提交到仓库。站点结构变更可能导致漏抓，<b>请以学校官网原文为准</b>。</p>
      <p id="meta-line"></p>
    </div>
  </section>
</main>

<nav class="tabbar" id="tabbar">
  <button data-view="list" data-filter="all" class="active"><span class="tab-icon-wrap"><svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2a5.4 5.4 0 0 0-5.4 5.4v3.1l-1.5 2.7h13.8l-1.5-2.7V8.6A5.4 5.4 0 0 0 12 3.2z"/><path d="M9.9 17.6a2.2 2.2 0 0 0 4.2 0"/></svg><span class="badge" id="badge-unread" hidden></span></span>通知</button>
  <button data-view="list" data-filter="fav"><span class="tab-icon-wrap"><svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.8l2.55 5.17 5.7.83-4.12 4.02.97 5.68L12 16.82l-5.1 2.68.97-5.68L3.75 9.8l5.7-.83z"/></svg><span class="badge" id="badge-fav" hidden></span></span>收藏</button>
  <button data-view="stats"><svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h16"/><path d="M7.6 19.4V11.2"/><path d="M12 19.4V5"/><path d="M16.4 19.4v-5.6"/></svg>统计</button>
  <button data-view="settings"><svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3.4"/><path d="M11.6 8H20"/><circle cx="9.5" cy="8" r="1.7"/><path d="M4 16h8.4"/><path d="M16.6 16H20"/><circle cx="14.5" cy="16" r="1.7"/></svg>设置</button>
</nav>

<div class="toast" id="toast"></div>

<script id="bootstrap" type="application/json">${escapeJsonForScript(bootstrap)}</script>
<script>
(function () {
  var BOOT = JSON.parse(document.getElementById('bootstrap').textContent);
  var KEY_READ = 'notice-radar:read', KEY_FAV = 'notice-radar:fav', KEY_THEME = 'notice-radar:theme';
  // 选校功能：记住"选了哪所学校、勾了哪些学院"（都只在本机）
  var KEY_SCHOOL = 'notice-radar:school', KEY_UNITS = 'notice-radar:units';
  var KEY_ORDER = 'notice-radar:order';
  var state = {
    items: BOOT.items.slice(), view: 'list', filter: 'all', source: 'all', query: '',
    read: new Set(lsRead(KEY_READ)), fav: new Set(lsRead(KEY_FAV)),
    // school=null 表示"没主动选过"→ 继续显示内置/默认学校的数据（老用户不受影响）
    school: lsRead(KEY_SCHOOL)[0] || null,
    units: lsRead(KEY_UNITS),
    // 列表顺序：date = 按发布日分组（默认）；due = 只看临近截止的，按剩余天数升序
    order: (function () { try { return localStorage.getItem(KEY_ORDER) === 'due' ? 'due' : 'date'; } catch (e) { return 'date'; } })(),
    pendingSchool: null
  };

  function lsRead(key) { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch (e) { return []; } }
  function lsWrite(key, arr) { try { localStorage.setItem(key, JSON.stringify(arr)); } catch (e) {} }
  // 是否"以应用形式"运行（装到主屏幕 / 套壳 APK）——决定更新方式是刷新外壳还是下载新 APK
  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      navigator.standalone === true || location.search.indexOf('app=1') >= 0;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]; }); }
  function host(url) { try { return new URL(url).host; } catch (e) { return ''; } }

  // 当地时间一律按北京时间的自然日算，和 src/core/deadline.ts 保持一致：
  // 学生在食堂想着"今天截止"，不该因为 UTC 差 8 小时变成"昨天"。
  var BJ = 8 * 3600000, DAY = 86400000;
  function daysLeftOf(it) {
    if (!it.deadline) return null;
    var t = Date.parse(it.deadline + 'T00:00:00Z');
    if (!t) return null;
    var today = Math.floor((Date.now() + BJ) / DAY);
    return Math.floor((t + BJ) / DAY) - today;
  }
  function dueBadge(it) {
    var d = daysLeftOf(it);
    if (d === null) return '';
    if (d < 0) return d >= -7 ? '<span class="due over">已过期 ' + (-d) + ' 天</span>' : '';
    if (d > 60) return '';
    var text = d === 0 ? '今天截止' : d === 1 ? '明天截止' : '剩 ' + d + ' 天';
    return '<span class="due' + (d <= 7 ? ' urgent' : '') + '">' + text + '</span>';
  }
  // 内联 SVG 替代 ★☆☀☾：字形图标在不同平台字体下胖瘦不一，矢量图在任何系统都一样
  var ICON = {
    star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.6 5.27 5.82.85-4.21 4.1.99 5.79L12 16.88l-5.2 2.73.99-5.79-4.21-4.1 5.82-.85z"/></svg>',
    sun: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2.2M12 19v2.2M4.2 12H2M22 12h-2.2M6.6 6.6L5 5M19 19l-1.6-1.6M17.4 6.6L19 5M5 19l1.6-1.6"/></svg>',
    moon: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.3A8.5 8.5 0 1 1 9.7 3.5a7 7 0 0 0 10.8 10.8z"/></svg>'
  };
  function tagColor(tag) {
    // 与 Android 端 ui/Tokens.kt 的 tagColor 同一套语义色。
    // 返回 CSS 变量而不是硬编码色值，深浅主题下自动跟着变。
    if (!tag) return 'var(--tag-other)';
    if (/考试|补考|缓考/.test(tag)) return 'var(--tag-exam)';
    if (/教管|教学/.test(tag)) return 'var(--tag-teach)';
    if (/学生事务/.test(tag)) return 'var(--tag-student)';
    if (/实践/.test(tag)) return 'var(--tag-practice)';
    if (/学术|讲座/.test(tag)) return 'var(--tag-academic)';
    return 'var(--tag-other)';
  }
  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg; el.classList.add('show');
    setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  /** 条目属于哪个学院/栏目：数据里带 unit 就用它，否则按源名「教务处·重要公告」取前缀 */
  function unitOf(it) {
    return it.unit || String(it.sourceName || '').split('·')[0] || '其它';
  }

  function visible() {
    var q = state.query.trim().toLowerCase();
    var out = state.items.filter(function (it) {
      if (state.filter === 'fav' && !state.fav.has(it.id)) return false;
      if (state.source !== 'all' && it.sourceId !== state.source) return false;
      // 主动选过学校之后：
      //   勾了学院 → 只看勾选的；一个都没勾 → 什么都不显示（列表会提示"请选择你关心的学院"）
      // 没主动选过学校 → 保持原来的全部显示（老用户不受影响）
      if (state.school) {
        if (!state.units.length) return false;
        if (state.units.indexOf(unitOf(it)) < 0) return false;
      }
      if (!q) return true;
      return (it.title + ' ' + (it.tag || '') + ' ' + it.sourceName).toLowerCase().indexOf(q) >= 0;
    });
    if (state.order !== 'due') return out;
    // 按截止看：只留"还没过期或刚过期一周内"的，按剩余天数从紧到松
    return out
      .filter(function (it) { var d = daysLeftOf(it); return d !== null && d >= -7; })
      .sort(function (a, b) { return daysLeftOf(a) - daysLeftOf(b); });
  }

  var schoolChecks = {}, schoolCatalog = [];
  function renderSourceHealth() {
    var box = document.getElementById('source-health');
    box.hidden = !state.school;
    if (box.hidden) return;
    var sources = new Map();
    BOOT.bySource.forEach(function(s) { sources.set(s.sourceId, [s.sourceName, '']); });
    schoolCatalog.forEach(function(s) { sources.set(s.id, [s.name, s.url]); });
    Object.keys(schoolChecks).forEach(function(id) {
      var known = sources.get(id);
      sources.set(id, [schoolChecks[id].name || (known && known[0]) || id, known ? known[1] : '']);
    });
    var labels = {ok:'解析成功',network:'连接失败或超时',http:'HTTP 请求失败',empty:'页面返回但无解析结果',error:'抓取异常'};
    function time(v) { return v ? esc(new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})) : '暂无记录'; }
    box.innerHTML = '<summary>栏目抓取状态</summary><p>时间为北京时间。抓取异常时仍可查看已有归档，也可到官网核对。</p>' +
      (Object.keys(schoolChecks).length ? '' : '<p>该校还没有逐次检查记录，抓取后会显示。</p>') +
      Array.from(sources.keys()).map(function(id) {
        var c = schoolChecks[id], s = sources.get(id);
        var detail = c ? esc(labels[c.outcome] || '未知') + (c.status ? ' · HTTP ' + esc(c.status) : '') +
          ' · 解析 ' + esc(c.items) + ' 条 · 检查于 ' + time(c.checkedAt) + ' · 上次成功 ' + time(c.lastSuccessAt) : '暂无逐次检查记录';
        var name = esc(s[0]);
        var link = /^https?:[/][/]/i.test(s[1]) ? '<a href="' + esc(s[1]) + '" target="_blank" rel="noreferrer">' + name + '原栏目</a>' : name;
        return '<p>' + link + ' · ' + detail + '</p>';
      }).join('');
  }
  function renderChips() {
    renderSourceHealth();
    var counts = {};
    state.items.forEach(function (it) { counts[it.sourceId] = (counts[it.sourceId] || 0) + 1; });
    var rows = [['all', '全部', state.items.length]];
    BOOT.bySource.forEach(function (s) { rows.push([s.sourceId, s.sourceName, counts[s.sourceId] || 0]); });
    document.getElementById('chips').innerHTML = rows.map(function (r) {
      return '<button class="chip' + (state.source === r[0] ? ' active' : '') + '" data-source="' + esc(r[0]) + '">' +
        esc(r[1]) + ' <b>' + r[2] + '</b></button>';
    }).join('') +
      // 末尾多一个"按截止"：不改变来源筛选，只切换列表的排序口径
      '<button class="chip' + (state.order === 'due' ? ' active' : '') + '" data-order="due">' +
        (state.order === 'due' ? '✓ 按截止' : '按截止') + '</button>';
  }

  function renderList() {
    var items = visible();
    var box = document.getElementById('list');
    if (!items.length) {
      var needUnits = state.school && state.units.length === 0;
      box.innerHTML = '<div class="empty">' + (needUnits
        ? '请选择你关心的学院：设置 → 学校 / 学院 → 勾选后这里就会显示该学院的通知。'
        : (state.filter === 'fav'
          ? '还没有收藏。点通知卡片右下角的星标。' : '没有匹配的通知。')) + '</div>';
      return;
    }
    var groups = new Map();
    if (state.order === 'due') {
      // 按截止看时不按发布日分组——分组头要说的是"还剩多久"，不是"哪天发的"
      items.forEach(function (it) {
        var d = daysLeftOf(it);
        var head = d < 0 ? '刚过期' : d === 0 ? '今天截止' : d === 1 ? '明天截止' : d <= 7 ? '一周内截止' : '再往后';
        if (!groups.has(head)) groups.set(head, []);
        groups.get(head).push(it);
      });
    } else {
      items.forEach(function (it) {
        var day = it.date || '日期未知';
        if (!groups.has(day)) groups.set(day, []);
        groups.get(day).push(it);
      });
    }
    var html = '';
    groups.forEach(function (list, day) {
      html += '<section class="group"><h2>' + esc(day) + '<span class="n">' + list.length + ' 条</span></h2><div class="list">';
      list.forEach(function (it) {
        var isRead = state.read.has(it.id), isFav = state.fav.has(it.id);
        html += '<article class="item ' + (isRead ? 'read' : 'unread') + '">' +
          '<div class="meta"><span class="from">' + esc(it.sourceName) + '</span><span>' + esc(host(it.url)) + '</span>' + dueBadge(it) + '</div>' +
          '<a class="title" href="' + esc(it.url) + '" target="_blank" rel="noreferrer" data-open="' + esc(it.id) + '">' +
            (it.tag ? '<span class="tag" style="--c:' + tagColor(it.tag) + '">' + esc(it.tag) + '</span>' : '') + esc(it.title) + '</a>' +
          (it.url === 'https://www5.zzu.edu.cn/jwc/info/1125/5413.htm' ?
            '<details class="card"><summary>办事卡 · 已人工核对 · 2026-10-20 郑大微专业报名案例（已结束）</summary>' +
            '<p>资格：全日制在校且已注册的本科生；原则上主修与微专业不属同一专业，另须满足招生简章。</p>' +
            '<p>时间：2026 年 10 月 20–31 日。每人限报一个微专业。</p>' +
            '<p>入口：校园网主页 → 本科教育教学服务平台 → 微专业申请。请自行登录官网办理。</p>' +
            '<a href="https://www5.zzu.edu.cn/jwc/info/1125/5413.htm" target="_blank" rel="noreferrer">核对教务部原文：第二、三节</a></details>' : '') +
          '<button class="star' + (isFav ? ' on' : '') + '" data-fav="' + esc(it.id) + '" aria-label="收藏">' + ICON.star + '</button>' +
        '</article>';
      });
      html += '</div></section>';
    });
    box.innerHTML = html;
  }

  function renderStats() {
    var items = state.items;
    var now = Date.now(), dayMs = 86400000;

    // 总览：累计 / 最近 7 天 / 最近 30 天 / 有新增天数 / 单日最多
    var recent = function (days) {
      return items.filter(function (it) {
        var t = Date.parse(it.firstSeenAt || '');
        return t && t >= now - days * dayMs;
      }).length;
    };
    var perDay = {};
    items.forEach(function (it) {
      var d = String(it.firstSeenAt || '').slice(0, 10);
      if (d) perDay[d] = (perDay[d] || 0) + 1;
    });
    var dayKeys = Object.keys(perDay).sort();
    var busiest = dayKeys.slice().sort(function (a, b) { return perDay[b] - perDay[a]; })[0];
    var span = dayKeys.length
      ? Math.max(1, Math.round((Date.parse(dayKeys[dayKeys.length - 1]) - Date.parse(dayKeys[0])) / dayMs) + 1)
      : 0;
    document.getElementById('stats-overview').innerHTML = [
      [items.length, '累计归档'],
      [recent(7), '最近 7 天'],
      [recent(30), '最近 30 天'],
      [dayKeys.length + ' / ' + span, '有新增天数 / 跨度'],
      [busiest ? perDay[busiest] : 0, busiest ? '单日最多（' + busiest + '）' : '单日最多'],
      [BOOT.bySource.length, '覆盖来源'],
    ]
      .map(function (r) {
        return '<div><b>' + esc(String(r[0])) + '</b><span>' + esc(String(r[1])) + '</span></div>';
      })
      .join('');

    var trend = BOOT.__trend || [];
    var max = Math.max.apply(null, [1].concat(trend.map(function (t) { return t.count; })));
    document.getElementById('trend').innerHTML = trend.map(function (t) {
      return '<div class="bar" title="' + esc(t.day) + '：' + t.count + ' 条"><span style="height:' +
        Math.round(t.count / max * 100) + '%"></span><em>' + esc(t.day.slice(8)) + '</em></div>';
    }).join('') || '<div class="empty">还没有数据</div>';

    var maxSrc = Math.max.apply(null, [1].concat(BOOT.bySource.map(function (s) { return s.count; })));
    document.getElementById('sources').innerHTML = BOOT.bySource.map(function (s) {
      return '<div class="src"><span class="src-name">' + esc(s.sourceName) + '</span><span class="src-bar"><i style="width:' +
        Math.round(s.count / maxSrc * 100) + '%"></i></span><b>' + s.count + '</b></div>';
    }).join('') || '<div class="empty">还没有数据</div>';

    // 按标签
    var tagCounts = {};
    items.forEach(function (it) { if (it.tag) tagCounts[it.tag] = (tagCounts[it.tag] || 0) + 1; });
    var tagRows = Object.keys(tagCounts).map(function (t) { return [t, tagCounts[t]]; })
      .sort(function (a, b) { return b[1] - a[1]; });
    var maxTag = Math.max.apply(null, [1].concat(tagRows.map(function (r) { return r[1]; })));
    document.getElementById('tags').innerHTML = tagRows.length
      ? tagRows.map(function (r) {
          return '<div class="src"><span class="src-name">' + esc(r[0]) + '</span><span class="src-bar"><i style="width:' +
            Math.round(r[1] / maxTag * 100) + '%"></i></span><b>' + r[1] + '</b></div>';
        }).join('')
      : '<div class="empty">还没有带标签的通知</div>';

    // 星期分布（用"第一次看到"的日期，看学校发布习惯）
    var weekdays = [0, 0, 0, 0, 0, 0, 0];
    items.forEach(function (it) {
      var t = Date.parse(it.firstSeenAt || '');
      if (t) weekdays[new Date(t).getUTCDay()]++;
    });
    var maxWeekday = Math.max.apply(null, [1].concat(weekdays));
    var names = ['日', '一', '二', '三', '四', '五', '六'];
    document.getElementById('weekdays').innerHTML = weekdays.map(function (count, i) {
      return '<div class="bar" title="周' + names[i] + '：' + count + ' 条"><span style="height:' +
        Math.round(count / maxWeekday * 100) + '%"></span><em>' + names[i] + '</em></div>';
    }).join('');
  }

  function renderChrome() {
    var unread = state.items.filter(function (it) { return !state.read.has(it.id); }).length;
    document.getElementById('pill').textContent = '共 ' + state.items.length + ' 条 · 未读 ' + unread;
    var bu = document.getElementById('badge-unread');
    bu.hidden = unread === 0; bu.textContent = unread > 99 ? '99+' : String(unread);
    var bf = document.getElementById('badge-fav');
    bf.hidden = state.fav.size === 0; bf.textContent = String(state.fav.size);
    document.getElementById('meta-line').textContent =
      '数据生成时间：' + BOOT.generatedAt.replace('T', ' ').slice(0, 16) + ' UTC · 归档 ' + BOOT.total + ' 条' +
      (dataIsStale() ? ' · 数据已超过 6 小时未更新' : '');
  }

  function dataIsStale() {
    var generated = Date.parse(BOOT.generatedAt || '');
    return Number.isFinite(generated) && Date.now() - generated > 6 * 60 * 60 * 1000;
  }

  function showView(view) {
    state.view = view;
    document.getElementById('view-list').hidden = view !== 'list';
    document.getElementById('view-stats').hidden = view !== 'stats';
    document.getElementById('view-settings').hidden = view !== 'settings';
    Array.prototype.forEach.call(document.querySelectorAll('#tabbar button'), function (b) {
      b.classList.toggle('active', b.dataset.view === view && (view !== 'list' || b.dataset.filter === state.filter));
    });
    if (view === 'stats') renderStats();
    // 这里原来还调一个 loadPushState 函数，它在 v0.11.0 删掉第三方推送时一起删了 ——
    // 每次点"设置"都抛一次 ReferenceError（页面照常切换，但控制台每次报一次，checkVersion 也再没跑到）。
    if (view === 'settings') checkVersion(false);
  }

  function renderAll() { renderChips(); renderList(); renderChrome(); }

  // 输入不逐字重建列表：手快的时候（中文输入法、长按连打）每敲一个字重建 200 张卡片，
  // 低端机上就会看到"字出来了、列表还没跟上"。90ms 合并成一次。
  var queryTimer = 0;
  document.getElementById('q').addEventListener('input', function (e) {
    var value = e.target.value;
    clearTimeout(queryTimer);
    queryTimer = setTimeout(function () { state.query = value; renderList(); }, 90);
  });
  document.getElementById('chips').addEventListener('click', function (e) {
    var chip = e.target.closest('.chip'); if (!chip) return;
    if (chip.dataset.order) {
      state.order = state.order === 'due' ? 'date' : 'due';
      try { localStorage.setItem(KEY_ORDER, state.order); } catch (err) {}
      renderChips(); renderList(); showView('list');
      return;
    }
    state.source = chip.dataset.source;
    if (state.filter === 'fav') state.filter = 'all';
    renderChips(); renderList(); showView('list');
  });
  // 点收藏 / 点标题：只改这一张卡片的 DOM，不重建整张列表。
  // 原来每次点 ☆ 都 renderList()（200 张卡片全重画），手机上就会有半秒的"按了没反应"。
  document.getElementById('list').addEventListener('click', function (e) {
    var fav = e.target.closest('[data-fav]');
    if (fav) {
      var id = fav.dataset.fav;
      var on = !state.fav.has(id);
      if (on) state.fav.add(id); else state.fav.delete(id);
      lsWrite(KEY_FAV, Array.from(state.fav));
      // 图标本身不变，实心/空心由 .on 的 CSS 切换，这里不碰 innerHTML（省一次重排）
      fav.classList.toggle('on', on);
      fav.setAttribute('aria-pressed', on ? 'true' : 'false');
      // 例外：正在看"收藏"页时取消收藏，卡片必须立刻消失，这时才重建
      if (state.filter === 'fav' && !on) renderList();
      renderChrome();
      return;
    }
    var open = e.target.closest('[data-open]');
    if (open) {
      var oid = open.dataset.open;
      var card = open.closest('.item');
      if (card && !state.read.has(oid)) {
        card.classList.remove('unread');
        card.classList.add('read');
      }
      state.read.add(oid);
      lsWrite(KEY_READ, Array.from(state.read));
      renderChrome();
    }
  });
  document.getElementById('tabbar').addEventListener('click', function (e) {
    var btn = e.target.closest('button'); if (!btn) return;
    state.filter = btn.dataset.filter || 'all';
    state.source = 'all';
    renderChips(); renderList(); showView(btn.dataset.view);
  });
  // ---------- 深浅色：按一下立刻变，不刷新、不重载 ----------
  // 换的是 <html> 上的 class + color-scheme + theme-color（手机状态栏），
  // 三样都改才不会出现"内容变了、顶部状态栏还是黑/白"的错觉。
  function systemDark() { return matchMedia('(prefers-color-scheme: dark)').matches; }
  function effectiveDark() {
    var html = document.documentElement;
    if (html.classList.contains('dark')) return true;
    if (html.classList.contains('light')) return false;
    return systemDark();
  }
  function paintTheme(mode, dark) {
    var html = document.documentElement;
    html.classList.remove('dark', 'light');
    if (mode) html.classList.add(mode);
    html.style.colorScheme = dark ? 'dark' : 'light';
    var meta = document.getElementById('theme-color');
    if (meta) meta.setAttribute('content', dark ? '#151311' : '#FBFAF7');
    var btn = document.getElementById('theme');
    if (btn) {
      btn.innerHTML = dark ? ICON.sun : ICON.moon;
      btn.title = dark ? '切到浅色' : '切到深色';
      btn.setAttribute('aria-label', btn.title);
      btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
    }
  }
  document.getElementById('theme').addEventListener('click', function () {
    var next = effectiveDark() ? 'light' : 'dark';
    paintTheme(next, next === 'dark');
    lsWrite(KEY_THEME, [next]);
  });
  // 没手动选过（= 跟随系统）时，系统白天/夜间切换也要跟着变
  try {
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
      var html = document.documentElement;
      if (!html.classList.contains('dark') && !html.classList.contains('light')) paintTheme(null, systemDark());
    });
  } catch (e) {
    // 老浏览器没有 addEventListener 版 MediaQueryList，忽略即可（重开页面仍是对的）
  }
  paintTheme(
    document.documentElement.classList.contains('dark') ? 'dark'
      : document.documentElement.classList.contains('light') ? 'light' : null,
    effectiveDark()
  );

  // ---------- 学校 / 学院选择（读的是同源的 data/schools/*，不参与抓取） ----------
  var schoolIndex = null;
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /** 把 dashboard-data.json 的地址换成同目录 data/schools/<file>，四个镜像都能用 */
  function schoolUrls(file) {
    return [BOOT.dataPath].concat(BOOT.dataUrls || []).map(function (u) {
      return String(u).replace(/[^/]*$/, 'data/schools/' + file);
    });
  }
  /** 依次尝试各镜像；全失败返回 null（不抛错，交给界面提示） */
  function fetchJson(urls) {
    return urls.reduce(function (p, u) {
      return p.then(function (got) {
        if (got) return got;
        return fetch(u, { cache: 'no-store' })
          .then(function (r) { return r.ok ? r.json() : null; })
          .catch(function () { return null; });
      });
    }, Promise.resolve(null));
  }
  function schoolById(id) {
    var list = (schoolIndex && schoolIndex.schools) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function renderSchoolState() {
    var s = schoolById(state.school);
    var el = document.getElementById('school-state');
    if (!el) return;
    el.textContent = s
      ? '当前：' + s.name + (state.units.length ? '（已选 ' + state.units.length + ' 个学院）' : '（还没勾选学院）')
      : '未选择（正在显示默认学校）';
  }
  function chipStyle(on) {
    return 'margin:4px 6px 0 0;padding:6px 10px;border-radius:999px;font-size:12px;cursor:pointer;' +
      'border:1px solid ' + (on ? 'var(--accent,#B23A2E)' : 'var(--line,#8884)') + ';' +
      'background:' + (on ? 'var(--accent,#B23A2E)' : 'transparent') + ';' +
      'color:' + (on ? '#fff' : 'inherit') + ';';
  }
  function renderUnitChips(school) {
    var box = document.getElementById('unit-box');
    if (!box) return;
    if (!school || !school.units || !school.units.length) { box.hidden = true; return; }
    box.hidden = false;
    document.getElementById('unit-title').textContent = school.name + ' · 学院 / 栏目';
    var list = document.getElementById('unit-list');
    list.innerHTML = school.units.map(function (u) {
      var on = state.units.indexOf(u.name) >= 0;
      return '<button data-unit="' + esc(u.name) + '" style="' + chipStyle(on) + '">' +
        esc(u.name) + ' <span style="opacity:.7">' + u.count + '</span></button>';
    }).join('');
    Array.prototype.forEach.call(list.querySelectorAll('[data-unit]'), function (b) {
      b.addEventListener('click', function () {
        var n = b.getAttribute('data-unit');
        var i = state.units.indexOf(n);
        if (i >= 0) state.units.splice(i, 1); else state.units.push(n);
        lsWrite(KEY_UNITS, state.units);
        renderUnitChips(school); renderSchoolState(); renderList();
      });
    });
  }
  /**
   * 排序：已接入 → 重点（人工挑选的 152 所）→ 本科 → 专科 → 成人 → 校名。
   * 名单有 3167 所，不排序的话搜「大学」得到的是官方名单顺序（按省份），很难用。
   */
  function schoolRank(s) {
    var level = s.level === '本科' ? 0 : s.level === '专科' ? 1 : 2;
    return (s.status === 'active' ? 0 : 1) * 1000 + (s.featured ? 0 : 1) * 100 + level * 10;
  }
  function schoolSort(a, b) {
    var d = schoolRank(a) - schoolRank(b);
    return d !== 0 ? d : String(a.name).localeCompare(String(b.name), 'zh');
  }
  /** 命中校名 / 省份 / 城市 / 拼音 / 简称 / 学校标识码 */
  function schoolMatches(s, qq) {
    return [s.name, s.province, s.city, s.pinyin, s.abbr, s.code].some(function (v) {
      return String(v == null ? '' : v).toLowerCase().indexOf(qq) >= 0;
    });
  }
  function renderSchoolList(q) {
    var list = document.getElementById('school-list');
    var countEl = document.getElementById('school-count');
    if (!list) return;
    var all = (schoolIndex && schoolIndex.schools) || [];
    var qq = String(q || '').trim().toLowerCase();
    // 没输关键词时只给「已接入 + 重点高校」：3167 所全列出来既慢又没用
    var pool = qq
      ? all.filter(function (s) { return schoolMatches(s, qq); })
      : all.filter(function (s) { return s.status === 'active' || s.featured; });
    var hit = pool.slice().sort(schoolSort);
    var activeCount = 0;
    for (var i = 0; i < all.length; i++) if (all[i].status === 'active') activeCount++;
    if (countEl) {
      countEl.textContent = qq
        ? '匹配 ' + hit.length + ' 所' + (hit.length > 40 ? '（只显示前 40 所，继续输入可缩小范围）' : '')
        : '全国共 ' + all.length + ' 所高校（已接入 ' + activeCount + ' 所）· 直接搜校名 / 省份 / 城市';
    }
    hit = hit.slice(0, 40);

    if (!hit.length) {
      list.innerHTML = '<p class="hint">没找到匹配的学校。可试试校名、省份或城市（例如 成都、电子科技）。</p>';
      return;
    }
    list.innerHTML = hit.map(function (s) {
      var active = s.status === 'active';
      var where = [s.province, s.city].filter(Boolean).join(' · ');
      var tags = s.tags || [];
      // 双一流是官方标签，最有用；民办次之（两者不会同时出现）
      var badge = tags.indexOf('双一流') >= 0
        ? '<span style="color:var(--accent)">双一流</span> '
        : tags.indexOf('民办') >= 0
          ? '<span style="opacity:.7">民办</span> '
          : '';
      var level = s.level === '本科' ? '' : '<span style="opacity:.7">' + esc(s.level) + '</span> ';
      return '<button data-school="' + esc(s.id) + '" style="display:block;width:100%;text-align:left;' +
        'margin:5px 0;padding:8px 10px;border-radius:10px;border:1px solid var(--line,#8884);' +
        'background:transparent;opacity:' + (active ? '1' : '.75') + ';cursor:pointer;color:inherit">' +
        '<b>' + esc(s.name) + '</b> ' + badge + level + '<span style="opacity:.7">' + esc(where) + '</span> ' +
        (active
          ? '<span style="color:var(--tag-student)">已接入' + (s.total ? ' · ' + s.total + ' 条' : '') + '</span>'
          : '<span style="opacity:.7">待接入</span>') +
        '</button>';
    }).join('');
    Array.prototype.forEach.call(list.querySelectorAll('[data-school]'), function (b) {
      b.addEventListener('click', function () { chooseSchool(b.getAttribute('data-school')); });
    });
  }
  function note(text) {
    var el = document.getElementById('school-note');
    if (el) el.textContent = text || '';
  }
  function hideConfirm() {
    var btn = document.getElementById('school-confirm');
    if (btn) btn.hidden = true;
  }
  /**
   * 还没接入的学校：说清原因，并给一条带校名预填的「申请接入」直达链接。
   * 全国名单里有 3166 所还没接入 —— 与其让用户干看着，不如让需求直接变成 issue。
   */
  function showRequestNote(s) {
    state.pendingSchool = null;
    hideConfirm();
    renderUnitChips(null);
    var el = document.getElementById('school-note');
    if (!el) return;
    var url = 'https://github.com/Yang-Yin734/notice-radar-site/issues/new?template=adapter-request.yml' +
      '&title=' + encodeURIComponent('[adapter] ' + s.name) + '&school=' + encodeURIComponent(s.name);
    el.innerHTML =
      esc('「' + s.name + '」还没有接入：需要有该校栏目的选择器配置才能抓取。') +
      '<a href="' + url + '" target="_blank" rel="noopener" style="margin-left:6px">申请接入这所学校 ›</a>' +
      '<br><span style="opacity:.8">接入方法见 docs/add-your-school.md —— 大多数站点一段 YAML 就行，欢迎直接提 PR。</span>';
  }
  function chooseSchool(id) {
    var s = schoolById(id);
    if (!s) return;
    if (s.status !== 'active') {
      showRequestNote(s);
      return;
    }
    state.pendingSchool = id;
    renderUnitChips(s);
    note('已选「' + s.name + '」。勾选你关心的学院，然后点下面的「确认切换」。');
    var btn = document.getElementById('school-confirm');
    if (btn) { btn.hidden = false; }
  }
  function applySchool(id) {
    var s = schoolById(id);
    if (!s || !s.file) return Promise.resolve(false);
    return fetchJson(schoolUrls(s.file)).then(function (data) {
      if (!data || !data.items || !data.items.length) {
        toast('这所学校的数据暂时取不到（镜像/网络问题），仍显示原来的通知');
        return false;
      }
      state.items = data.items;
      state.source = 'all';
      state.school = id;
      schoolChecks = data.sourceChecks || {};
      schoolCatalog = Array.isArray(data.sourceCatalog) ? data.sourceCatalog : [];
      state.pendingSchool = null;
      lsWrite(KEY_SCHOOL, [id]);
      // 渠道 chips 要跟着新数据重建（不同学校的源完全不同）
      var seen = {};
      BOOT.bySource = [];
      state.items.forEach(function (it) {
        if (!seen[it.sourceId]) { seen[it.sourceId] = 1; BOOT.bySource.push({ sourceId: it.sourceId, sourceName: it.sourceName }); }
      });
      renderChips(); renderList(); renderSchoolState();
      toast('已切换到 ' + s.name + (state.units.length ? '（已选 ' + state.units.length + ' 个学院）' : ''));
      return true;
    });
  }
  function ensureIndex() {
    if (schoolIndex) { renderSchoolList(document.getElementById('school-search').value); renderSchoolState(); return Promise.resolve(schoolIndex); }
    return fetchJson(schoolUrls('index.json')).then(function (idx) {
      if (!idx || !idx.schools) { note('学校目录取不到（镜像/网络问题），稍后再试。'); return null; }
      schoolIndex = idx;
      renderSchoolList(document.getElementById('school-search').value);
      renderSchoolState();
      return idx;
    });
  }
  (function initSchoolPicker() {
    var pick = document.getElementById('school-pick');
    var picker = document.getElementById('school-picker');
    var search = document.getElementById('school-search');
    if (!pick || !picker || !search) return;
    var confirmBtn = document.createElement('button');
    confirmBtn.id = 'school-confirm';
    confirmBtn.className = 'iconbtn';
    confirmBtn.textContent = '确认切换';
    confirmBtn.hidden = true;
    picker.insertBefore(confirmBtn, document.getElementById('unit-box'));
    function syncPickerLabel() { pick.textContent = picker.hidden ? '展开选择' : '收起'; }
    syncPickerLabel();
    pick.addEventListener('click', function () {
      picker.hidden = !picker.hidden;
      syncPickerLabel();
      if (!picker.hidden) ensureIndex();
    });
    search.addEventListener('input', function () { renderSchoolList(search.value); });
    confirmBtn.addEventListener('click', function () {
      var s = schoolById(state.pendingSchool);
      if (!s) { note('先在上面选一所学校。'); return; }
      var unitText = state.units.length ? '（' + state.units.join('、') + '）' : '（尚未勾选学院，列表会提示你先勾选）';
      if (!confirm('切换到「' + s.name + '」？\\n\\n将立即刷新为该学校的通知' + unitText)) return;
      applySchool(s.id).then(function (ok) { if (ok) { picker.hidden = true; syncPickerLabel(); } });
    });
    document.getElementById('unit-all').addEventListener('click', function () {
      // 注意：确认切换后 pendingSchool 会被清空，所以这里两个都要看
      var s = schoolById(state.pendingSchool || state.school);
      if (!s) return;
      state.units = (s.units || []).map(function (u) { return u.name; });
      lsWrite(KEY_UNITS, state.units);
      renderUnitChips(s); renderSchoolState(); renderList();
    });
    document.getElementById('unit-none').addEventListener('click', function () {
      var s = schoolById(state.pendingSchool || state.school);
      state.units = [];
      lsWrite(KEY_UNITS, state.units);
      renderUnitChips(s); renderSchoolState(); renderList();
    });
    // 回过头的用户：直接恢复上次选的学校
    if (state.school) ensureIndex().then(function () { return applySchool(state.school); });
    // 深链：URL 带 #school 时直接打开"设置 → 学校/学院"（也方便自动化验证）
    if (location.hash === '#school') { showView('settings'); picker.hidden = false; ensureIndex(); }
  })();
  // ---------- 数据刷新：内置/缓存永远可用，网络按镜像顺序尝试 ----------
  var KEY_DATA_CACHE = 'notice-radar:data-cache';
  function labelOf(url) {
    if (url.indexOf('jsdelivr') >= 0) return 'jsDelivr 镜像';
    if (url.indexOf('statically') >= 0) return 'Statically 镜像';
    if (url.indexOf('githack') >= 0) return 'githack 镜像';
    if (url.indexOf('github.io') >= 0) return 'GitHub Pages';
    if (url.indexOf('appassets') >= 0) return '内置数据';
    return url;
  }
  function isNewer(a, b) {
    if (!a) return false;
    if (!b) return true;
    return String(a) > String(b); // ISO 时间串可以直接比大小
  }
  function applyData(data, sourceLabel) {
    if (!data || !data.items) return false;
    state.items = data.items;
    BOOT.total = data.total || data.items.length;
    if (data.bySource) BOOT.bySource = data.bySource;
    if (data.generatedAt) BOOT.generatedAt = data.generatedAt;
    BOOT.dataSource = sourceLabel;
    computeTrend();
    renderAll();
    if (state.view === 'stats') renderStats();
    renderDataInfo();
    return true;
  }
  function cacheData(data, sourceLabel) {
    try {
      localStorage.setItem(KEY_DATA_CACHE, JSON.stringify({ at: Date.now(), source: sourceLabel, data: data }));
    } catch (e) {
      /* 配额满了就算了，内置数据仍在 */
    }
  }
  function loadCached() {
    var c = lsRead(KEY_DATA_CACHE)[0];
    return c && c.data ? c : null;
  }
  function renderDataInfo() {
    var el = document.getElementById('data-info');
    if (!el) return;
    var when = String(BOOT.generatedAt || '').replace('T', ' ').slice(0, 16);
    el.textContent = '数据时间 ' + when + ' UTC · 来源：' + (BOOT.dataSource || '内置数据') +
      (dataIsStale() ? ' · 超过 6 小时未更新，请检查网络或稍后再试' : '');
  }
  function refreshFromNetwork(manual) {
    var urls = [BOOT.dataPath].concat(BOOT.dataUrls || []);
    var i = 0;
    if (manual) toast('正在检查更新…');
    (function next() {
      if (i >= urls.length) {
        BOOT.dataSource = BOOT.dataSource || '内置数据';
        renderDataInfo();
        if (manual) toast('所有数据源都连不上，继续用本机数据（' + state.items.length + ' 条）');
        return;
      }
      var url = urls[i++];
      fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' })
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .then(function (data) {
          if (!data || !data.items) throw new Error('数据格式不对');
          if (isNewer(data.generatedAt, BOOT.generatedAt)) {
            applyData(data, labelOf(url));
            cacheData(data, labelOf(url));
            if (manual) toast('已更新 ' + state.items.length + ' 条（来自 ' + labelOf(url) + '）');
          } else {
            BOOT.dataSource = labelOf(url);
            renderDataInfo();
            if (manual) toast('已是最新（' + state.items.length + ' 条）');
          }
        })
        .catch(function () {
          next();
        });
    })();
  }
  document.getElementById('refresh').addEventListener('click', function () {
    refreshFromNetwork(true);
  });

  function computeTrend() {
    var days = [], now = new Date(BOOT.generatedAt);
    for (var i = 13; i >= 0; i--) {
      days.push({ day: new Date(now.getTime() - i * 86400000).toISOString().slice(0, 10), count: 0 });
    }
    var index = {};
    days.forEach(function (d, i) { index[d.day] = i; });
    state.items.forEach(function (it) {
      var day = String(it.firstSeenAt || '').slice(0, 10);
      if (day in index) days[index[day]].count++;
    });
    BOOT.__trend = days;
  }

  var savedTheme = lsRead(KEY_THEME)[0];
  if (savedTheme === 'dark' || savedTheme === 'light') document.documentElement.classList.add(savedTheme);

  computeTrend();
  renderAll();
  showView('list');

  var deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); deferredPrompt = e;
    var install = document.createElement('button');
    install.className = 'iconbtn'; install.textContent = '安装';
    install.addEventListener('click', function () {
      if (!deferredPrompt) return;
      deferredPrompt.prompt(); deferredPrompt = null; install.remove();
    });
    var refreshBtn = document.getElementById('refresh');
    refreshBtn.parentNode.insertBefore(install, refreshBtn);
  });

  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      // 网页版**不弹任何"有新版本"提示**：新外壳装好就让它立即接管，
      // 并且只在页面不可见（用户切走了）时静默刷新，绝不打断阅读。
      // 加上 sw.js 本身对外壳走"网络优先"，所以这个链接永远是最新的。
      function activateQuietly(worker) {
        if (!worker) return;
        try {
          worker.postMessage({ type: 'SKIP_WAITING' });
        } catch (e) {
          /* 忽略 */
        }
        if (document.visibilityState === 'hidden') {
          setTimeout(function () {
            if (document.visibilityState === 'hidden') location.reload();
          }, 400);
        }
      }
      if (reg.waiting && navigator.serviceWorker.controller) activateQuietly(reg.waiting);
      reg.addEventListener('updatefound', function () {
        var installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', function () {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) activateQuietly(installing);
        });
      });
      // 长时间挂着的应用也定期去看看有没有新版
      setInterval(function () { reg.update().catch(function () {}); }, 30 * 60 * 1000);
    }).catch(function () { /* 离线是加分项，失败不影响使用 */ });
  }

  // Android：引导下载 APK（可选，想用原生应用才需要）；iOS：引导"添加到主屏幕"
  (function installBanner() {
    var KEY = 'notice-radar:install-dismissed';
    var ua = navigator.userAgent;
    var isAndroid = /Android/i.test(ua);
    var isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!isAndroid && !isIOS) return;
    if (isStandalone()) return; // 已经以应用形式打开（装到主屏幕）就别再劝装了
    if (lsRead(KEY)[0] === '1') return;
    var banner = document.getElementById('install-banner');
    if (isIOS) {
      document.getElementById('install-title').textContent = '装成 iPhone 应用';
      document.getElementById('install-desc').textContent = 'Safari → 分享 → 添加到主屏幕';
      var btn = document.getElementById('apk-download-top');
      btn.textContent = '看步骤';
      btn.setAttribute('href', '#');
      btn.addEventListener('click', function (ev) { ev.preventDefault(); showView('settings'); });
    }
    banner.hidden = false;
    document.getElementById('apk-dismiss').addEventListener('click', function () {
      banner.hidden = true;
      lsWrite(KEY, ['1']);
    });
  })();

  // ---------- 版本检查（只做说明，网页版不弹更新提示） ----------
  // 为什么网页版不需要"更新提示"：页面本身是 GitHub Pages 上的最新构建，
  // sw.js 对外壳走"网络优先"，新版本会自动接管 —— 用户没有任何需要手动做的事。
  // 以前这里在"已装到主屏幕的 PWA"上会误判成原生应用，弹出"下载 APK"，属于 bug。
  function cmpVersion(a, b) {
    var pa = String(a).replace(/^v/, '').split('.').map(Number);
    var pb = String(b).replace(/^v/, '').split('.').map(Number);
    for (var i = 0; i < 3; i++) {
      var x = pa[i] || 0, y = pb[i] || 0;
      if (x !== y) return x > y;
    }
    return false;
  }
  function checkVersion(manual) {
    var stateEl = document.getElementById('ver-state');
    var hintEl = document.getElementById('ver-hint');
    if (manual) hintEl.textContent = '检查中…';
    // APK 内的 version.json 就是随包那份（永远等于自己），所以必须按镜像顺序去网上找：
    // 本地/同源 → CDN 镜像 → GitHub Pages
    var urls = [BOOT.versionFile].concat(
      (BOOT.dataUrls || []).map(function (u) {
        // 用 indexOf 而不是正则：这段 JS 是模板字符串的一部分，正则里的反斜杠会被吃掉
        var cut = u.indexOf('dashboard-data.json');
        return cut >= 0 ? u.slice(0, cut) + 'version.json' : u;
      }),
    );
    var i = 0;
    (function tryNext() {
      if (i >= urls.length) {
        if (manual) hintEl.textContent = '连不上版本服务器（离线也能正常用）';
        return;
      }
      var url = urls[i++];
      fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' })
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .then(function (v) {
          if (v && v.version && cmpVersion(v.version, BOOT.version)) {
            stateEl.textContent = '线上已是 v' + v.version + '（当前页面 v' + BOOT.version + '）';
            hintEl.textContent = '网页版会自动跟随最新版本，刷新一次即可；无需手动更新';
          } else {
            stateEl.textContent = '当前版本 v' + BOOT.version + '，已是最新';
            hintEl.textContent = '检查时间：' + new Date().toLocaleTimeString();
          }
        })
        .catch(function () {
          tryNext();
        });
    })();
  }
  document.getElementById('check-update').addEventListener('click', function () { checkVersion(true); });

  // ---------- 本机数据 ----------
  document.getElementById('clear-read').addEventListener('click', function () {
    state.read = new Set();
    lsWrite(KEY_READ, []);
    renderList(); renderChrome();
    toast('已清除已读标记');
  });
  document.getElementById('clear-fav').addEventListener('click', function () {
    state.fav = new Set();
    lsWrite(KEY_FAV, []);
    renderList(); renderChrome();
    toast('已清除收藏');
  });

  // 启动：先用本机缓存（若比内置的新），再静默尝试网络；两者都失败也不影响打开
  (function boot() {
    var cached = loadCached();
    if (cached && isNewer(cached.data.generatedAt, BOOT.generatedAt)) {
      applyData(cached.data, cached.source || '本机缓存');
    } else {
      renderDataInfo();
    }
  })();
  checkVersion(false);

  // 首次使用：给一行"怎么用"的提示，点过"知道了"就永不再出现（存 localStorage）
  try {
    if (!localStorage.getItem('notice-radar:tips')) document.getElementById('tips').hidden = false;
  } catch (e) {}
  document.getElementById('tips-close').addEventListener('click', function () {
    document.getElementById('tips').hidden = true;
    try { localStorage.setItem('notice-radar:tips', '1'); } catch (e) {}
  });

  // 后台静默更新不要卡在打开后的第 800ms：那一刻用户往往正在点第一下。
  // 放到浏览器空闲时段，并且在离线/省流量模式下干脆不拉。
  (function scheduleRefresh() {
    var run = function () {
      if (navigator.onLine === false) return;
      refreshFromNetwork(false);
    };
    if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 5000 });
    else setTimeout(run, 2500);
  })();
})();
</script>
</body></html>
`;
}
