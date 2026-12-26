<div align="center">

<img src="docs/icon-192.png" width="88" height="88" alt="校园通知雷达">

# 校园通知雷达 · notice-radar

**把"没有 RSS、还被 WAF 挡着"的高校官网通知，变成可订阅、可关键词过滤、能推到手机的信息流。**

配置驱动 · 零服务器 · 不登录 · 任何学校 5 分钟接入

[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D22.18-339933.svg)](package.json)
[![version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fyang-yin734.github.io%2Fnotice-radar-site%2Fversion.json&query=%24.version&label=version&color=B23A2E)](CHANGELOG.md)
[![网页版](https://img.shields.io/badge/%E7%BD%91%E9%A1%B5%E7%89%88-%E6%89%93%E5%BC%80-B23A2E.svg)](https://yang-yin734.github.io/notice-radar-site/)

> 源码仓库现已**公开开源**。网页版、通知数据与 Android APK 同时自动发布到公开分发仓库
> [notice-radar-site](https://github.com/Yang-Yin734/notice-radar-site)，下面所有下载与在线阅读入口都指向它。

### 📲 [**下载 Android 安装包（APK）**](https://yang-yin734.github.io/notice-radar-site/notice-radar.apk)

装到手机上就是独立应用；也可以直接用网页版 → **<https://yang-yin734.github.io/notice-radar-site/>**（打不开？见[排查清单](#网页版打不开最常见的原因pages-被停用)）

</div>

---

## 两种用法，选一个

| | 怎么用 | 适合 |
|---|---|---|
| **下载 APK（独立应用）** | [点这里下载](https://yang-yin734.github.io/notice-radar-site/notice-radar.apk) → 手机上安装。首次会提示"允许安装未知来源应用" | 想把它当成一个正常 App：桌面图标、**打开不需要联网**、没有地址栏、不跳浏览器 |
| **直接用网页** | 打开 <https://yang-yin734.github.io/notice-radar-site/>，可"添加到主屏幕" | 不想装东西，或者用 iPhone |

> **APK 是纯原生应用**（Kotlin + Jetpack Compose 写的界面，不是网页壳）：
> - 界面与数据都打包在 APK 内（`android/app/src/main/assets/data`，约 75 KB：通知 + 学校目录 + 已接入学校的数据），**打开零网络、断网可用**
> - 没有 WebView、没有地址栏、不跳浏览器；外部链接才交给系统浏览器
> - 打开时先读内置数据，联网时按镜像顺序刷新：**githack → Statically → GitHub Pages → jsDelivr**（垫底），
>   因为 `github.io` 在国内经常打不开；抓到的新数据存在本机。
>   顺序是按**新鲜度**排的：githack 的 `max-age` 只有 60 秒，jsDelivr 对 `@main` 是 7 天/12 小时，
>   排第一会让"检查更新"永远看到旧版本号（踩过这个坑，见 [CHANGELOG](CHANGELOG.md) v0.15.1）。
>   版本号取**所有镜像里的最大者**，数据取**最新的那份** —— 单个 CDN 的缓存策略决定不了更新体系。
>   （这只是**数据**的镜像；**外壳 HTML 仍然只有 `github.io` 一个来源**，站点本身出问题见
>   [网页版打不开？](#网页版打不开最常见的原因pages-被停用)）
> - **应用内不会出现"安装到手机"的引导**（那只对网页版访客有意义）；网页版才有那个横幅
> - 系统栏内边距用 Compose 的 `Scaffold`/`WindowInsets` 正确处理，窗口底色跟随应用主题（含深色），
>   不会出现底部白条
> - 由 [android.yml](.github/workflows/android.yml) 在 GitHub 上构建（Gradle + apksigner，不用 bubblewrap）；
>   同一把密钥才能覆盖安装，包名与旧版一致，可直接升级
>   （密钥生成见 [`tools/make-android-keystore.mjs`](tools/make-android-keystore.mjs)）

---

## 现在能做什么

| 能力 | 怎么用 |
|---|---|
| **多校抓取** | `config/schools/<学校>.yaml` 一份预设一个学校；仓库已收录 **1248 份学校/栏目预设**，全国 3167 所高校目录中持续活跃更新（实时计数与明细见 [docs/schools.md](docs/schools.md)） |
| **选校索引瘦身** | 首屏优先加载仅含已接入学校的轻量索引 `data/schools/active-index.json`；网页版搜索时按需懒加载全量 3167 校目录，Android 自动合并内置索引 |
| **国内更新与 COS 镜像** | Android 应用内更新优先走国内广州节点镜像（SHA-256 校验，官方清单为信任锚），并改用前台服务支持后台持续下载；`deploy/cos-sync.py` 支持增量同步数据、RSS 与日历订阅至国内 COS |
| **全学期日历订阅与提醒** | 自动生成全站 `calendar.ics` 与分校 `calendars/<id>.ics`（RFC 5545），网页与 App 设置页支持一键「订阅日历」；办事型通知亦支持单条导出 `.ics` / 加入系统日历，App 在截止前 3 天 / 1 天 / 当天本地提醒 |
| **办事摘要卡与班群播报** | 网页版按规则提取办事关键要素（截止、对象、材料/平台等）内联展示；双端支持一键「转发」复制规范化班群播报文本 |
| **公告日期零容忍防线** | 修复列表页「月日/年份」分块解析并自愈存量错标，未来日期一律归入「日期待核」，三端分开标注发布日期与抓取时间 |
| **个人关键词过滤** | 支持配置本地关注词高亮提醒与静音词屏蔽，零账号配置支持 JSON 导入导出 |
| **静态 RSS 与桌面小组件** | 为全站与活跃学校生成独立 `feeds/<id>.xml`（RSS 2.0）；Android 原生支持近期截止通知桌面小组件 |
| **通用适配器 + 选择器覆盖** | 大部分站点只写 `item`/`title`/`date` 三个选择器；博达、瑞数站、日期在链接里（`dateFromLink`）都有现成写法 |
| **浏览器渲染兜底** | 部署机器人挑战的学院站用 `requiresBrowser: true`，云端 `xvfb` + 真窗口每天跑一次 |
| **三层降噪** | 源级关键词白/黑名单 → 事件级去重 → 用户画像过滤；同一件事的多次转发只留一条 |
| **分档推送** | `立即` / 日报 / 静音三档；推送通道 `webhook`、`email`、`stdout`（默认只开 stdout，不配就只落盘） |
| **截止日期倒计时** | 办事类通知（选课/报名/缴费/注册…）自动从**正文**里抠出截止日期，网页与 App 显示「剩 N 天」，还能一键**按截止排序**分成「今天 / 明天 / 一周内 / 再往后」 |
| **手机端真通知** | Android 应用接入 WorkManager + NotificationManager，每 30 分钟在后台比对一次，有新通知直接落系统通知栏（打开开关即可，不用装第三方） |
| **归档与检索** | `data/history.json` 按时间倒序，网页/应用里可搜关键词、按来源筛、收藏、标记已读 |
| **网页版（PWA）** | <https://yang-yin734.github.io/notice-radar-site/>：深浅色一键切换、首屏秒开、可添加到主屏幕、离线可看已加载内容 |
| **Android 原生应用** | Kotlin + Compose，数据打包在 APK 内，打开零网络；选学校/学院、收藏、推送设置全在本地 |
| **抓取成功率体检** | `radr rate`：逐校给出「正常 / 无条目 / 失败 / 跳过」与合计成功率，`--min` 可当 CI 门槛 |
| **健康告警 + 看门狗** | 连续失败才报红（跨境抖动不刷邮件）；`pages-watch` 每 6 小时探测线上站点，掉线即红 |
| **零服务器部署** | GitHub Actions 定时抓取与构建、Pages 承载网页版、Release 分发 APK；fork 后改配置即可自用 |
| **适配器市场** | `config/schools/registry.json` 登记维护者与验证日期，`radr schools` 查看 |

## 解决什么问题

学校通知散在教务处、学院、研究生院、新闻网十几个栏目里，而且：

1. **没有 RSS。** 想订阅只能自己写爬虫。
2. **有反爬。** 常见的是瑞数类 JS 挑战 WAF：非浏览器请求直接返回 `202` + 一个 2 KB 的挑战页。
3. **错过的代价很大。** 退课补选、重新学习报名、缓补考安排、推免名单、四六级报名——每条都有窗口期。

实测（2026-11-03，本机直连）：

| 源 | 结果 | 能否解析 |
|---|---|---|
| 教务处（重要公告 / 学生事务） | 200 / 28–31 KB | ✅ |
| 新闻网（公告 / 学术） | 200 / 97 KB | ✅ |
| 研究生院（通知） | 200 / 34 KB | ✅ |
| 学院官网（数学科学学院等） | **202 / 2.4 KB 挑战页**（无头浏览器会被回 400） | 🖥 云端虚拟显示器 + 可见浏览器渲染 |
| 公共 RSSHub | 10.5 s 超时 | ❌ 境内基本不可用 |

真正难的不是"能不能抓一次"，而是**每隔十分钟在海外机器上抓一次还能稳定**：境外 runner 到国内高校站点的路由是浮动的，同一批源的成功率长期只有 48% 左右（详见 [docs/monitoring.md](docs/monitoring.md)）——所以抓取这一层做了三件事：25 秒超时（不误杀慢但能通的源）、失败源当轮补抓一轮、非主链路学校限次重试。

## 日报长什么样

`radr run` 的输出就是一条可以直接发给 webhook / 邮件的 Markdown 消息（下面这张图由真实抓取结果渲染，生成脚本见 `tools/render-preview.mjs`）：

![日报预览](docs/preview.png)

## 30 秒上手

需要 Node ≥ 22.18（利用 Node 原生的 TypeScript 支持，仓库里跑无需编译步骤）。

**只想试试看**（不碰源码）：直接装 APK 或用网页版 —— 见页面顶部两个入口。

仓库已开源公开：可直接 `git clone` 本地运行或按指南接入新学校，网页、数据与 APK 也同步发布在
[notice-radar-site](https://github.com/Yang-Yin734/notice-radar-site)。

```bash
# 从仓库跑
git clone https://github.com/Yang-Yin734/notice-radar.git
cd notice-radar && npm install && npm link

# 手机装 Android 版（滚动更新的最新构建，公开可下）
# https://yang-yin734.github.io/notice-radar-site/notice-radar.apk
```

装好后可用两个命令名（`notice-radar` 与 `radr`）：

```bash
notice-radar list       # 看内置的学校预设
notice-radar schools    # 适配器市场：谁维护哪个学校
notice-radar doctor     # 体检：每个源能不能抓、解析出几条
notice-radar stats      # 归档频次统计（来源/标签/周/星期分布）
```

> - 包发的是**编译后的 JS**：Node 不允许对 `node_modules` 里的文件做类型剥离，否则 `npx` 直接报
>   `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`。细节见 [docs/publish.md](docs/publish.md)。
> - `npm i -g github:Yang-Yin734/notice-radar`（从 git 直装）在 **Windows 上不可靠**——npm 的
>   git 依赖准备阶段会因 `EPERM` 清理失败导致构建缺 typescript，已实测；Linux/macOS 上没有这个问题。

**要改配置、加自己学校**（推荐 clone）：

```bash
git clone https://github.com/Yang-Yin734/notice-radar.git
cd notice-radar
npm install

npm run doctor          # 先体检：每个源能不能抓、解析出几条
npm run run -- --dry    # 干跑：打印日报，不写状态、不推送

# 真发通知：在配置里启用通道 + 提供凭据（webhook 或邮件，见「推送通道」）
NOTICE_RADAR_WEBHOOK=https://open.feishu.cn/... npm run run
```

凭据写在环境变量里（Linux/macOS 用 `VAR=... command`，Windows PowerShell 用 `$env:VAR="..."; npm run run`）；也可以复制 `.env.example` 为 `.env` 填好 —— CLI 会自动加载它（用 Node 原生能力，不依赖 dotenv）。

## 命令

| 命令 | 作用 |
|---|---|
| `radr doctor` | 体检：逐源显示状态码、体积、耗时、解析条目数 + **近 N 次记录**（成功/失败构成，用来发现不稳定的源），一眼看出是"站点变了"还是"选择器过时了" |
| `radr run` | 抓取 → 解析 → 关键词过滤 → 去重 → 出日报 → 推送 → 更新状态 |
| `radr doctor --only=jwc-student` | 只体检指定源（调试时不用等其它源的间隔）；`--only` 逗号可多选 |
| `radr rate` | **抓取成功率体检**：一次跑完全部学校预设（默认 `config/schools/*.yaml`），逐校给出「正常 / 无条目 / 失败 / 跳过」与合计成功率；`--json=文件` 导出、`--min=0.8` 给 CI 当门槛 |
| `radr list` | 列出配置里的源与关键词数量 |
| `radr --version` | 打印版本 |
| `radr run --dry` | 不写状态、不推送（调试用） |
| `radr run --no-notify` | 只出日报不推送 |
| `radr run --json=data/latest.json` | 同时导出结构化 JSON，方便二次开发 |
| `radr run --write-always` | 即使没有新通知也写状态与产物（默认只在有新通知时写） |
| `radr run --allow-browser` | 允许抓「需要浏览器渲染」的源（学院站点会短暂弹出浏览器窗口，几秒后自动关闭） |
| `radr fetch <url> [--window] [--out=文件]` | 用浏览器渲染任意页面并导出 DOM —— 给 WAF 站点写选择器时用它 |
| `radr dashboard` | 把历史归档渲染成静态仪表盘（`docs/index.html`，GitHub Pages 用） |
| `radr test-notify` | 只发一条测试消息，验证推送密钥配好没有 |
| `radr stats [--json=文件]` | 通知频次统计：来源/标签/最近 12 周/星期分布/单日最多 |
| `radr digest [--date=YYYY-MM-DD \| --hours=24] [--notify]` | 每日日报：把一天的新通知合成**一条**消息。**默认只预览不发送**，加 `--notify` 才真发；空窗口默认不打扰（`--force` 可强发） |
| `radr schools [--json=文件]` | 适配器市场：列出已知学校预设与维护者 |
| `radr tiers [--days=14] [--json=文件]` | 查看关键词分档：哪些会立刻推、哪些进日报（调关键词时用） |
| `radr health [--json=文件] [--notify]` | 抓取健康检查：哪些源长期没动静（只读归档，不联网） |

### 源配置里还能写什么

```yaml
sources:
  - id: jwc-important
    name: 教务处·重要公告
    url: https://www.jwc.uestc.edu.cn/hard/?page=1
    adapter: uestc/jwc
    pages: 2          # 抓前两页（缺省 1）；URL 里写 {page} 可自定义参数名，翻页之间有间隔
    include: [选课, 退课]   # 命中才要
    exclude: [招标, 中标]   # 命中就丢
    silenceDays: 30   # 这个源多久没动静才怀疑它挂了（覆盖全局 alerts.silenceDays）
```

### 推送分级与每日日报

通知分两种：**错过就麻烦的**（退课/选课/缓补考/推免/奖学金…）和**晚一天看也没关系的**（讲座/论坛/公示）。
以前全都即时推，期中期末手机上会很吵。现在的分工是：

| 档位 | 什么时候推 | 由谁决定 |
|---|---|---|
| ⚡ **立刻推** | 命中 `push.urgent` 关键词（标题或标签） | `poll.yml` / `poll-math.yml` 每 10 分钟一轮 |
| 📋 **进日报** | 其余全部，每天早上 8:00 汇总成**一条** | [daily-digest.yml](.github/workflows/daily-digest.yml)（00:05 UTC） |
| 🔇 **静音** | 命中 `push.mute`，既不时推也不进日报（仍留在应用/仪表盘里） | 配置 |
| — | 那天完全没有新通知 → **不发** | 空日报默认不打扰 |

想恢复「所有新通知都即时推」的老行为：把配置里的 `push.digestRest` 改成 `false`。

```bash
radr tiers --days=30              # 看看当前词表会把归档里的通知怎么分档（调词表必用）
radr digest                       # 预览：昨天（北京时间）的日报，只打印不发送
radr digest --date=2026-09-28     # 指定某一天
radr digest --hours=24            # 滚动 24 小时
radr digest --out=digest.md       # 同时落盘
radr digest --notify              # 真发（走配置里的推送通道）
node tools/digest-preview.mjs     # 生成"日报长什么样"的预览页（可截图看效果）
```

> 一天的判定用**我们首次发现它的时间**（`firstSeenAt`），不是通知自身的日期 —— 那才代表"对你来说是新的"。
> 日报窗口按**北京时间**（UTC+8）算自然日。

### 抓取健康告警

最阴险的失败模式是**静默失效**：你以为一直在收通知，其实某个源两周前就抓挂了。所以：

| 信号 | 反应 |
|---|---|
| 某个源**连续** `alerts.failureStreak` 次（默认 3 ≈ 1 小时）抓取失败，或抓到了却解析出 0 条 | **发一条告警**（走配置里的推送通道；同一个源 `alerts.throttleHours` 小时内只报一次） |
| 该源**历史成功率低于 70%**（例如学校 WAF 只放行国内 IP） | 阈值**自动放宽到至少 6**（≈2 小时），免得反复打扰你；也可在源上写 `failureStreak: 8` 自己定 |
| 某个源写了 `alertOnFailure: false` | 完全不为它发故障告警（日报里的静默提示仍会兜底） |
| **所有**源都以网络层错误一起失败（`fetch failed` / 超时 / DNS）= 网络天气 | **不按故障告警**，只在连续 `alerts.weatherStreak` 次（默认 12 ≈ **4 小时**）时才提醒一次 |
| 单次失败，或同一轮里的重试 | **不告警**（poll 一轮主链路最多 3 次，这些尝试合并成一次失败） |
| 某源连续 `alerts.silenceDays` 天（默认 14）没有新通知 | **日报顶部**提示，不当急事推 |
| 某源从观察开始就没抓到过任何条目 | 同样在日报顶部提示（观察期不足 `warmupDays` 天不下结论） |

> **为什么要分"网络天气"**：GitHub runner 在境外，抓国内学校站点偶发整体不可达（跨境路由浮动，同一批源长期成功率约 48%）。
> 这时**不是你的源坏了**，而且你什么也做不了 —— 所以只在持续 4 小时以上才提醒一次。
> 但**只有全部源都连不上**才算天气：如果 5 个源里只挂 1 个，那正是需要提醒你的情况，照常告警。
>
> **个别源长期不稳怎么办**（实测：研究生院站点对境外 IP 更严，历史上云端成功率只有 35~40%；现在靠 25 秒超时 +
> 失败源当轮补抓，主链路多数轮次已经能 5/5 全成）：
> 它的阈值会自动放宽（成功率 <70% → 至少 6 次），也可以在源上显式写 `failureStreak: 8`
> 或 `alertOnFailure: false`。想彻底摆脱跨境抖动，也可以让抓取跑在国内机器上 —— 见「可选：在本机（或国内机器）跑」
> 一节；但默认不需要，云端这套已经够用。

**通知会丢吗？不会。** 全部源失败时状态文件不会被改动，所以下一轮成功时会把这些通知当作新增照常补发 ——
代价只是晚到（最多等到下一次成功，通常几分钟到十几分钟）。

```bash
radr health                       # 手动查：哪些源长期没动静（只读归档，不联网）
radr doctor --only=jwc-important  # 单独体检某个源（是站点变了还是网络问题）
node tools/alert-scenario-check.mjs   # 自检两条告警路径（网络天气 vs 单源真坏）
```

告警结果留痕可查：`data/alerts.json`（谁在什么时候告警过）、`data/runs.json`（每个源最近 20 次记录）。

### 想知道"抓取到底靠不靠得住"：`radr rate`

`doctor` 只看一所学校、只看当下；`runs.json` 只记**状态变化**（安静的成功不记，否则一天 72 次提交），
所以它那个百分比能发现"不稳定"，但**不是可用率**。要一个真实数字就真跑一遍：

```bash
radr rate                          # 默认跑 config/schools/ 下全部学校预设，逐校出成功率
radr rate --json=data/rate.json    # 导出结构化报告
radr rate --min=0.8                # 低于 80% 就以退出码 1 结束（给 CI 用）
```

口径：成功率 = 正常 / 计入统计的源；**"跳过"（需要浏览器但没开 `--allow-browser`）不进分母**；
**抓到了却解析不出条目算失败** —— 选择器过时就是这么表现的，不能算成功。

> **实测（2026-11-03，同一份配置）**：本机国内网络直连 **100%**；GitHub runner 上 30 个源最近 20 次记录合计
> **235/490 = 48%** —— 但这是"源·次"口径，很多源在相邻轮次里严格 `ok fail ok fail` 交替，说明成败取决于这一轮
> 分到的 runner 出口路由，而不是源本身坏了。所以抓取层不是靠"更多次重试"堆成功率，而是：**25 秒超时**（不误杀慢源）、
> **失败源当轮补抓一轮**（实测常有 2/5 被救回）、**非主链路学校限次重试**（2 次、12 秒）。改后单轮主链路的实测结果是
> 2/5（补抓救回 2 个）到 5/5 全成，非主链路学校 15/18 到 18/18。想自己随时量一次，可以在 Actions 页面手动跑 **rate** 工作流。

**嫌吵或想调**：`alerts.failureNotify: false` 关掉故障告警；`alerts.failureStreak: 6` 改成"约 2 小时都不通才提醒"；
某个源本来就更新慢（假期栏目）可以单独给它写 `silenceDays`。

> 「需要浏览器渲染」的源在云端被跳过（`skipped`）**不算故障**，不会误报。
> 寒暑假本来就安静，所以静默提示只是"值得跑一次 `radr doctor` 确认"，不会替你下结论。

## 已支持

| 学校 | 源 | 适配器 | 状态 |
|---|---|---|---|
| 电子科技大学 | 教务处·重要公告 | `uestc/jwc` | ✅ 实测可解析 |
| 电子科技大学 | 教务处·学生事务公告 | `uestc/jwc` | ✅ 实测可解析 |
| 电子科技大学 | 新闻网·公告 | `html-list`（通用） | ✅ 实测可解析 |
| 电子科技大学 | 新闻网·学术 | `html-list`（通用） | ✅ 实测可解析 |
| 电子科技大学 | 研究生院·通知 | `uestc/gr` | ✅ 实测可解析（境外出口偶有抖动） |
| 电子科技大学 | 数学科学学院·教务公告 | `html-list` + 浏览器 | ✅ 云端每天 08:00 一轮 |
| 电子科技大学 | 数学科学学院·学生工作 | `html-list` + 浏览器 | ✅ 云端每天 08:00 一轮 |

想加自己学校？看 **[docs/add-your-school.md](docs/add-your-school.md)** —— 大多数站点只要写一段 YAML。
**全部已接入学校的栏目数、通知数、最新一条日期**见 [docs/schools.md](docs/schools.md)（每轮抓取自动重建，不会过期；仓库目前共 1248 份预设配置）。

> **新接入的学校默认「只抓不推」**：预设里写一行 `collectOnly: true`，条目就只进归档、仪表盘与按校数据
> （网页版/应用的选校里能看到这所学校及其通知），但不推送、不进日报、抓失败也不告警；
> 确认抓稳了把那一行删掉就开始推送。全国名单里陆续接入的学校都从这一档开始 ——
> 目前已有 **西南财经大学**（成都）、**西安电子科技大学**、**华中科技大学**、**中山大学**、
> **天津大学**、**江南大学**、**西安交通大学**、**西北工业大学**、**南京大学**、
> **中国海洋大学**、**厦门大学**、**南开大学**、**郑州大学**、**华东师范大学**、**北京师范大学**、
> **湖南大学**、**南京农业大学**、**上海财经大学** 十八所，全部是只采集状态
> （接入新学校可以用 `node tools/probe-batch.mjs tools/candidates-6.txt` 批量探选择器）。

### 🖥 学院级站点：为什么要"真实浏览器"

数学科学学院官网部署了瑞数（RiverSecurity）类 JS 机器人挑战，实测：

| 访问方式 | 结果 |
|---|---|
| 普通 HTTP 请求（Node fetch） | `202` + 2.4 KB 挑战页 |
| 带上挑战页下发的 Cookie 重放 | 仍是 `202` |
| **无头浏览器（headless Chrome/Edge）** | **`400 Bad Request`** —— 它认得出无头 |
| **真实浏览器窗口** | ✅ 正常渲染，拿到完整通知列表 |

所以这两个源用 `browserHeadless: false` 渲染，**两处都能跑**：

| 运行位置 | 怎么跑 | 时间 |
|---|---|---|
| GitHub Actions | `poll-math.yml`：给 runner 挂虚拟显示器（Xvfb）跑真实（非无头）Chrome | **每天北京 08:00** |
| 你的电脑 | `tools/run-daily.ps1 -Push`（计划任务，每天一次）| 开机时补漏；高频任务只用 `-HttpOnly` 跑教务处，不碰学院 |

**为什么云端能跑**：不是伪造 UA、也没有隐藏 `navigator.webdriver`——就是启动一个**真的、非无头的** Chrome，只不过它的"屏幕"是 Xvfb 提供的虚拟显示器。站点拒绝的是"无头"这个特征，而这里根本没有无头。

**为什么一天只跑一次**：这类站点部署机器人挑战是为了挡爬虫。我们每天只去看一次最新通知，且单源串行、带间隔；不跟着 `poll` 每 10 分钟打。这也是为什么它单独一个 workflow 而不是塞进 `poll`。

> 如果你的学校站点连真实浏览器都不放行（换了更强的检测），那就只能靠本机跑 + 班级群兜底了 —— 本项目不接受为了让脚本通过而去逆向挑战算法或伪造指纹的 PR。

## 本机跑（可选：国内出口）

**默认不需要看这一节。** 云端 `poll` 一直在跑，不开电脑也能收到通知。这一节只给两类人：「要求分钟级」和「某几所学校云端始终抓不动」。

**为什么会有这个开关**：GitHub 的 runner 在境外，抓国内学校站点长期成功率约 **48%**（uestc 教务处五个源在补抓机制上线前只有 20–25%；跨境链路经常是"连上了却迟迟不回"）。同一份配置在本机是 **100%**、响应 200ms。这不是选择器问题，是出口问题 —— 加并发改不了它，只能靠超时放宽 + 当轮补抓缓解。

2026-10-31 起云端已做三件事（都不需要你动手）：单请求超时 15s → **25s**、对失败的源单独补抓一轮、其它学校失败也限次重试。实测主链路多数轮次 5/5。但出口本身不会变，换个时间段仍可能掉。

`tools/run-daily.ps1` 一次跑完：同步云端状态 → 抓取 → 重建网页 → 写 `data/poller.json` → 提交并推回 main。推回之后网页与应用立刻看到国内出口抓到的内容，而云端 `poll` 读到 `poller.json` 会主动让路（20 分钟窗口），不会重复通知。

| 用法 | 命令 | 实测占用（2026-10-31，本机） |
|---|---|---|
| 高频主力 | `run-daily.ps1 -HttpOnly -Push` | **2.1 秒 / 107 MB / 1 个进程** —— 只跑教务处 5 个纯 HTTP 源 |
| 全量（含学院） | `run-daily.ps1 -Push` | 14.3 秒 / node 111 MB，**整棵进程树峰值 1068 MB / 18 个进程**（Chromium，跑完即退，空闲不占内存） |

学院源（数学学院）被 WAF 挡着、要真的浏览器窗口，所以拆开跑：高频只跑教务处，学院源每天一两次全量就够。注册成计划任务：`tools/install-local-task.ps1 -PushBack -HttpOnly -IntervalMinutes 30`（卸载：加 `-Uninstall`）。

**它怎么决定抓哪些源**（这一步直接决定你会不会收到重复推送）：

```
git pull 同步云端状态 ──成功──► 加 -HttpOnly 就只跑教务处 5 源，否则跑全部源
        │
        └──失败（网络不通）──► 只跑学院 2 源（云端几乎抓不动这几个源，撞车概率最低）
```

本地和云端各记一份"已见通知"状态，所以**不同步就跑全量 = 同一条通知推两次**。降级成"只跑学院"就是为了避开这个陷阱。

> 本机离线超过 20 分钟，云端 poll 自动接管：退化成跨境抓取（长期成功率 48%），但状态只在成功时写入、成功那轮会补抓全量列表，所以**只是慢，不会漏**。
> 不想用本机了：`tools/install-local-task.ps1 -Uninstall`。卸载后顺手删掉 `data/poller.json` 里的让路信号 —— 云端读不到这个文件就照常抓取。

## 完全不用 GitHub：在本机（或国内机器）跑

**先说结论：推送本来就不经过 GitHub。** 整条链路是 `radr run` → 你配的推送通道（webhook / 邮件），
GitHub Actions 只是"帮你定时执行 `radr run`"的免费 runner。所以把它换到任何一台机器上都行：

| 跑在哪 | 成本 | 抓国内站点 | 要不要一直开机 |
|---|---|---|---|
| **自己的电脑**（Windows 计划任务） | 0 | ✓ 直连，没有跨境抖动 | 是（开机才推） |
| **国内小服务器**（轻量云 ~¥10/月） | 低 | ✓✓ 最稳 | 不用 |
| **NAS / 树莓派 / 旧手机 Termux** | 0（用现有硬件） | ✓ | 不用 |
| Gitee 等国内托管 | 0 | ✓ | 不用，但要改造流水线，限制较多 |

> 顺带解决一个老问题：GitHub 的 runner 在境外，抓国内学校站点长期成功率只有一半左右，同一批源还会在相邻轮次里 ok/fail 交替。
> 换到国内机器上跑就没有这回事了 —— 学院那两个 WAF 源也不再需要 Xvfb，直接开真浏览器即可。

**Windows 一键安装（本机）**：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\install-local-task.ps1
```

它会：检查 Node 版本与 `.env` 里的推送通道凭据（没有就提醒你只会抓取、不推送）→ 装依赖 →
把**状态放在仓库外**（默认 `%USERPROFILE%\notice-radar-data`，**完全不碰 git**）→
注册计划任务（默认每 30 分钟抓一次 + 每天 09:00 抓学院源）→ **立刻试跑一次并打印日志尾部**。

| 参数 | 作用 |
|---|---|
| `-IntervalMinutes 15` | 抓取间隔（默认 30 分钟） |
| `-DataDir D:\radar-data` | 状态与日志目录（默认 `%USERPROFILE%\notice-radar-data`） |
| `-SkipMath` | 不注册学院（WAF）源的每日任务 |
| `-AllowBrowser` | 让主任务也抓"需要浏览器"的源（会短暂弹窗，默认关） |
| `-PushBack` | 改用**抓完推回 main**模式（走 `tools/run-daily.ps1`）：状态在仓库内 `data/`，每次跑 commit + push，网页与应用立刻看到国内出口的内容 |
| `-HttpOnly` | 仅配合 `-PushBack`：只跑教务处 5 个纯 HTTP 源（2 秒 / 107 MB），适合 10–30 分钟一次的高频 |
| `-Uninstall` | 卸载这两个计划任务 |

**电脑要一直开着用？用低占用那条命令**：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\install-local-task.ps1 -PushBack -HttpOnly -IntervalMinutes 30
```

注册出来的任务每 30 分钟跑一次 `run-daily.ps1 -HttpOnly -Push`：**2 秒、107 MB、1 个进程**，跑完完全退出 —— 没有常驻服务，空闲不占任何内存，只有计划任务到点拉起。抓完自动 commit 并推回 main，网页 / 应用 / 云端三边看到的是同一份国内出口数据。

为什么不带 `-HttpOnly`：学院源要开 Chromium，整棵进程树峰值约 1 GB、18 个进程，只在跑的那 14 秒存在 —— 8 GB 内存的机器上会被你感觉到。学院源另建一条低频任务即可（`run-daily.ps1 -Push`，每天一次）。

> 每次 push 都会触发一次 GitHub Pages 构建，而 Pages 有「每小时 10 次」的软限制。30 分钟间隔是 2 次/小时，安全；改成 5 分钟会撞限额，Pages 反而更新不及时。

```powershell
# 看结果 / 手动跑一次 / 卸载
Get-Content logs\daily.log -Tail 40                                  # -PushBack 模式：日志在仓库里
Get-Content "$env:USERPROFILE\notice-radar-data\run.log" -Tail 40    # 独立模式：日志在仓库外
Start-ScheduledTask -TaskName notice-radar-local
powershell -File tools\install-local-task.ps1 -Uninstall
```

**Linux / 国内云服务器一键装（systemd + Xvfb）**：

```bash
sudo bash deploy/install.sh          # 装 Node、Chrome、Xvfb，建 radar 用户，装两个 systemd timer
sudo -u radar bash deploy/verify.sh  # 体检：成功率 ≥90% 才算这台机器合格
```

装完是「系统用户 `radar` + 状态放在 `/var/lib/notice-radar`（仓库外，不碰 git）」，
主源每 5 分钟一轮、学院源每 4 小时一轮（挂 Xvfb 跑真 Chrome）。
**完整步骤、阿里云学生券该买什么、切流与回滚**见 [deploy/README.md](deploy/README.md)。

**函数计算（Serverless，0 元、24 小时、不占本机）**：

```bash
npm run build && node deploy/fc/build.mjs   # 生成代码包 deploy/fc/code/
s deploy                                    # 阿里云函数计算（需 @serverless-devs/s）
```

状态存 OSS、定时触发器每 5 分钟一轮，长期落在函数计算的免费额度内，因此**不需要续费**。
学院那两个瑞数 JS 挑战源仍交给 GitHub Actions 的 xvfb 跑（FC 没有浏览器）。
**前置准备（OSS 桶 / RAM Key）、环境变量、成本表与排错**见 [deploy/fc/README.md](deploy/fc/README.md)。

> ⚠️ **别和云端同时跑**：两边各记一份"已见"状态，同一条通知会推两次。
> 本机接管后请直接禁用 poll / poll-math 工作流。
>
> 说明：网页版与应用目前从 GitHub Pages / jsDelivr 取数据（**接收推送不受影响**）。
> 想让"读通知"也脱离 GitHub：把 `docs/` 放到自己的服务器或国内对象存储即可，
> 应用里的镜像地址在 `android/.../AppData.kt` 的 `DATA_URLS`、网页版在 `dataUrls`。

> 想让它也能跑全量，把脚本里的 `$startProxy` 改成 `$true`（自动拉起代理再同步）。

注册计划任务（每天 09:00）：

```powershell
$repo = 'D:\path\to\notice-radar'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument ('-NoProfile -ExecutionPolicy Bypass -File "{0}"' -f (Join-Path $repo 'tools\run-daily.ps1')) `
  -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Daily -At '08:00'
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
Register-ScheduledTask -TaskName 'notice-radar-daily' -Action $action -Trigger $trigger `
  -Settings $settings -Force
```

几个已经踩过的坑，写在这里省得你再撞：

- **必须"仅在用户登录时运行"**（不加 `-User`/`-Password` 就是这种）。学院站点会拒绝无头浏览器，抓取时要弹一个可见浏览器窗口，会话 0 里没有桌面，任务会失败。
- **`-StartWhenAvailable` 别省**：08:00 电脑没开（或睡眠），开机后会自动补跑，通知照收。
- **脚本必须存成 UTF-8 with BOM**。Windows PowerShell 5.1 读无 BOM 的 UTF-8 脚本会按 GBK 解码，中文注释直接让解析报错——这个坑我们撞过。检查：`[System.IO.File]::ReadAllBytes('tools\run-daily.ps1')[0..2]` 应该是 `239 187 191`。
- 抓取时会短暂弹出浏览器窗口（几秒自动关），所以别把这个时间点设在你开会/演示的时间。

查状态、看日志、删任务：

```powershell
Get-ScheduledTaskInfo -TaskName 'notice-radar-daily' | Select NextRunTime, LastTaskResult
Get-Content 'D:\path\to\notice-radar\logs\daily.log' -Tail 30 -Encoding UTF8
Unregister-ScheduledTask -TaskName 'notice-radar-daily' -Confirm:$false   # 不想要了就删
```

> 脚本每次会把 `data/state.json` 的变更**提交到本地仓库（不推送）**，这样工作区保持干净，
> 下次 `git pull --rebase` 不会被"本地已修改的状态文件"挡住。

## 接自己学校：两条路

**A. 通用适配器（推荐，5 分钟，不写代码）**

```yaml
sources:
  - id: jwc-notice
    name: 教务处·通知公告
    url: https://jwc.example.edu.cn/tzgg.htm
    adapter: html-list
    baseUrl: https://jwc.example.edu.cn
    selectors:
      item: ul.news-list li      # 列表项容器（F12 抄 class）
      title: a@title             # a 取文本，a@title / a@href 取属性
      link: a@href
      date: span.date
    include: [选课, 考试, 报名, 奖学金]
    exclude: [招标, 采购, 中标]
```

**B. 专属适配器（结构特殊时，如"链接靠 JS 拼、分类藏在锚文本里"）**

照 `src/adapters/uestc/jwc.ts` 抄一个，然后在 `src/adapters/index.ts` 注册。

## 零服务器：挂在 GitHub Actions 上

1. Fork 或用这个模板建仓库
2. （可选）Settings → Secrets and variables → Actions 里加推送凭据，如 `NOTICE_RADAR_WEBHOOK`
3. 完事。`.github/workflows/poll.yml` 每 10 分钟跑一次

它靠把"见过哪些通知 ID"提交回 `data/state.json` 实现增量推送——**不需要服务器、不需要数据库**。

### 新用户开启通知：4 步

> 项目**不内置任何第三方推送服务**：通知发给**你自己选的通道** —— 通用 webhook（飞书/钉钉/自建服务）
> 或 SMTP 邮件。什么都不配也完全能用：条目照常进归档、仪表盘与按校数据，只是不会主动打扰你。

**第 1 步 · 建自己的仓库（约 1 分钟）**

- 点仓库右上角 **Fork**，或 **Use this template** 建一个新仓库
- 建议**保持 Public**：私有仓库的 Actions 有分钟数限额，而且 60 天无提交会被停用定时任务

**第 2 步 · 改成你学校的源（约 1 分钟）**

- 编辑 `config/schools/uestc.yaml`（或照 [docs/add-your-school.md](docs/add-your-school.md) 加自己学校），把 `sources` 换成你关注的栏目

**第 3 步 · 在配置里启用通道（约 1 分钟）**

```yaml
notify:
  - type: webhook            # 飞书/钉钉/自建服务：HTTP POST 一段 JSON
    urlEnv: NOTICE_RADAR_WEBHOOK
  # - type: email            # 邮件：凭据用 SMTP_URL / MAIL_TO / MAIL_FROM
```

**第 4 步 · 填凭据并验证（约 1 分钟）**

- 仓库 **Settings → Secrets and variables → Actions → Secrets → New repository secret**
  - webhook：名字 `NOTICE_RADAR_WEBHOOK`，值就是那个 POST 地址
  - 邮件：`SMTP_URL`（形如 `smtps://user:pass@smtp.example.com:465`）、`MAIL_TO`、`MAIL_FROM`
- **Actions → notify-test → Run workflow**（只发一条测试消息，不抓站点）
- 收到「推送通道测试」就成功了；也可以直接看仓库里的 `data/last-notify.json`（推送结果会提交回仓库，便于查证）
- 没配任何远端通道时这一步会打印"没有东西可测"并**直接跳过**（退出码 0），不会因为"没配推送"就把 CI 弄红

**本机想先试试？** 把凭据写进项目根目录的 `.env`（已被 gitignore）：

```bash
cp .env.example .env   # 填入 NOTICE_RADAR_WEBHOOK=...
node src/cli.ts test-notify          # 只发一条测试消息
node src/cli.ts run --dry            # 演练：抓取但不写状态、不推送
```

**常见卡点**

| 现象 | 原因 |
|---|---|
| 通知没发出去 | 配置里没启用通道（`notify: []` 或只有 stdout），或凭据没填对环境变量名 |
| 一直没推送 | 仓库 60 天没有提交 → GitHub 自动停用了定时任务（Actions 页面会有提示） |
| 某个源一直没消息 | 站内有 JS 挑战的源默认跳过，需要 `--allow-browser`（见「合规与边界」） |
| 收不到"新版本"提示 | 0.15.1 以前的版本会取"第一个能连上的镜像"的版本号，而 jsDelivr 对 `@main` 的缓存最长 7 天，于是拿着旧版本号判定"已是最新"。0.15.1 起改成**遍历所有镜像取最大版本** + 数据新鲜度校验 + 5 分钟粒度的 `?v=` 破缓存；设置页会显示"远端 v几"便于自查 |
| 配置里写了 `serverchan` 之类 | 这些第三方通道已在 v0.11.0 移除，校验会直接报错并告诉你改用什么 |


只在**真有新通知**时才写状态与产物，所以不会每 10 分钟空转出一个提交（否则一天 144 个，提交历史会被淹掉）。也正因如此：**本地要推之前先 `git pull --rebase`**，不然容易撞上机器人刚提交的状态。

两个必须知道的限制：
- GitHub 的 cron 用 UTC，最小间隔 5 分钟，且**实际执行会延迟几分钟**；仓库 60 天无提交时定时任务会被自动停用。
- 想更实时就把 workflow 的 cron 改密一点，或在本机用系统计划任务跑同一条命令（`radr run`）。

### 境外 runner 抓不到怎么办：故障判定是分级的

宿主机在境外时，抓境内学校站点会**偶发整体不可达**（实测约每 3 次有 1 次）。如果每次都让 CI 变红，你的邮箱会被 GitHub 的失败通知淹没；但一律放过又会让真故障（站点改版、解析全废）没人发现。

所以判定是分级的（`tools/health.ts`，有单元测试）：

| 连续"所有源都抓不到" | 结果 |
|---|---|
| 1–2 次 | 只记 `::warning::`，CI 仍是绿的 —— 当作网络天气 |
| **第 3 次** | 判为真故障，CI 变红（`::error::`），这次会发邮件 |
| 第 4 次及以后 | 静默（同一个故障期只打扰你一次） |
| 任意一次成功 | 计数清零，下个故障期重新报 |

失败不会导致**漏报**：失败的那次不写状态，下一次成功运行时会把期间所有新通知一起推给你。

关于状态提交的权限：`poll` 需要把"见过哪些通知"提交回仓库，工作流里已经声明了 `permissions: contents: write`，**实测开箱可用，不用改仓库设置**。

> 只有在公司/组织策略限制过、或你把那段 `permissions` 删掉的情况下，才会在最后"提交状态"那步失败（失败时会直接告诉你点哪里：Settings → Actions → General → Workflow permissions → Read and write）。

## 项目结构

```
src/
  cli.ts                  run / doctor / rate / health / tiers / digest / dashboard / list …
  dashboard.ts            把归档渲染成 PWA 应用（内联 CSS + 原生 JS，零依赖）
  core/
    fetch.ts              限速、退避重试、编码嗅探（gbk 也能吃）
    browser.ts            浏览器渲染抓取（CDP 驱动本机 Chrome/Edge，不引 puppeteer）
    config.ts             YAML + zod 校验，配错立刻报错
    normalize.ts          稳定 ID、宽松日期解析、相对链接补全
    dedupe.ts             按 ID + 事件内容两级去重（同一件事挂多个栏目只算一次）
    history.ts            归档：留下内容供展示与检索，跨源命中记进 alsoIn
    filter.ts             关键词包含/排除
    deadline.ts           从标题/正文抽截止日期，算剩余天数
    detail.ts             按需抓详情页正文（只对办事类通知），并发限流
    tiers.ts              三档分级判定（立刻推 / 日报 / 静音）
    runs.ts               每个源最近 20 次结果（成功率与体检的数据源）
    health.ts             静默失效检测、网络天气 vs 单源真坏
    digest.ts             日报渲染
    report.ts             Markdown / JSON / 体检表
  adapters/
    html-list.ts          通用列表页适配器（选择器写在 YAML）
    uestc/jwc.ts          教务处专属适配器
    uestc/gr.ts           研究生院专属适配器
  notify/index.ts         webhook / 邮件 / stdout（不内置任何第三方推送服务）
android/                  Kotlin + Compose 原生应用（数据打包进 APK）
  app/src/main/java/…/AppUi.kt      界面（时间轴、按截止排序、行式设置）
  app/src/main/java/…/NoticeNotify.kt  WorkManager 定时 + NotificationManager 真通知
  app/src/main/res/drawable/ic_launcher_foreground.xml  自适应图标前景（与 PNG 同参）
docs/                     GitHub Pages 根目录
  index.html              应用（构建产物，由 npm run dashboard 生成）
  dashboard-data.json     应用的数据源
  manifest.webmanifest    PWA 清单（名称/图标/主题色）
  sw.js                   Service Worker（外壳缓存 + 离线回落）
  icon-512.png 等         图标全套（tools/make-icon.py 生成，别手改）
tests/
  fixtures/uestc/*.html   真实页面快照（测试不依赖网络）
tools/
  run-tests.mjs           跨 Node 版本稳定的测试入口
  capture-fixtures.mjs    重抓快照
  make-icon.py            生成图标：5 档 mipmap + favicon + PWA 图 + 自适应前景对照
  build-schools.mjs       按校数据与全国目录
  render-preview.mjs      日报预览页（README 里那张日报图就是它渲染的）
  prepare-android-assets.mjs  把数据同步进 APK 资源
config/
  schools/uestc.yaml      学校预设（全量）
  schools/uestc-math.yaml 只含学院源（云端 poll-math 每天用）
  sources.example.yaml    新学校模板
```

## 工程上的三个关键选择

1. **测试跑在真实页面快照上。** 网站改版时，`npm run capture` 重抓一次、`npm test`，就能区分"解析逻辑坏了"还是"网络抽风"——定位成本从半天降到一分钟。这也是本仓库最值得你抄走的东西。
2. **通用适配器优先。** 90% 的学校只写 YAML，贡献门槛从"会写爬虫"降到"会填表格"。有门槛的地方就没有社区。
3. **状态只存通知 ID。** 不存正文、不存个人信息、不碰任何账号——所以这个仓库可以放心公开。

## 合规与边界

本项目**明确不做**以下事情，也**不接受**相关 PR：

- 不抓取需要登录的页面（教务系统、成绩、课表、个人信息）
- **不做指纹伪装**：不伪造 UA、不隐藏 `navigator.webdriver`、不逆向 JS 挑战算法去骗过 WAF。
  对需要执行 JS 的公开页面，本项目只走"**真实浏览器渲染**"这一条路（本地默认关闭，需 `--allow-browser` 显式同意；
  云端用 Xvfb 虚拟显示器跑非无头 Chrome）。这条路的边界很清楚：**浏览器是真的，屏幕是假的**；
  一旦站点升级到连真浏览器都拦，本项目的态度是"不支持"，而不是去研究它的检测算法。
- 不收集任何用户数据：没有服务端、没有埋点，密钥只在你自己仓库的 Secrets 里
- 不提供任何形式的"代刷""代签"

同时请遵守：只抓公开页面、单源串行且带间隔（默认 1.2 s）、**自行确认目标站点的 `robots.txt` 与使用条款**、站点异常时退避重试而不是狂刷。
浏览器渲染的源请**低频**运行（每天几次足够），不要在云端对着学校站点高频打。

站点结构变更导致失效、以及因使用本项目产生的任何后果，由使用者自行承担。

## 已知限制

- **默认只看第一页**：不追求历史回溯，第一页足够；确有必要可以在源配置里写 `pages: 2`。
- **学院级源也在云端跑**：`poll-math.yml` 每天北京 08:00 用 Xvfb + 真实（非无头）Chrome 渲染一次，见上面「为什么需要可见浏览器」。
- **Actions 时效**：cron 最小 5 分钟且会延迟，重要窗口期请自己盯一眼。

## 路线图

- [x] **M0** 骨架 + 教务处/新闻网/研究生院适配器 + fixture 测试 + Actions 定时 + 推送通道（当时是 Server酱，v0.11.0 已移除）
- [x] **M1** 跨源去重、日报预览图、Release v0.1.0、[good first issue 清单](docs/good-first-issues.md)
- [x] **M2** 通知归档仪表盘（GitHub Pages，可搜索/按来源筛选）+ 邮件通道 + 归档原始数据 + [Release v0.2.0](../../releases)
- [x] **M2.5** 升级为**手机/电脑都能用的 PWA 应用**：底部标签栏、收藏与已读、深色模式、可添加到主屏幕、离线可用（[Release v0.3.0](../../releases)）
- [x] **M3** 发布到 npm（`npx notice-radar`）+ 通知频次统计（`radr stats`）+ 适配器市场（[registry.json](config/schools/registry.json)，CI 校验"不许有野生预设"）
- [ ] **M4** 多校聚合（一个订阅里混多所学校）+ 主题订阅（按关键词而不是按学校）+ iOS Web Push
      —— 其中「全国 3167 所的选校 / 逐校接入」已先行落地（见上面「选学校 / 选学院」）

## 应用：手机、电脑都能用

推送只告诉你"有什么新的"，想翻旧通知就得靠归档。每次抓到新通知都会追加进 `data/history.json`，
并自动重建一个**可以直接当应用用的网页**（两个抓取工作流都会在提交状态时顺带重建）：

| 手机（390px，深色） | 电脑（1280px） |
|---|---|
| ![手机版](docs/app-mobile.png) | ![电脑版](docs/app-desktop.png) |

- **在线打开**：[yang-yin734.github.io/notice-radar-site](https://yang-yin734.github.io/notice-radar-site/)
- **装到手机上**（PWA，可离线）：
  - Android：Chrome 菜单 → **安装应用 / 添加到主屏幕**
  - iPhone：Safari → 分享 → **添加到主屏幕**
- 手机上是**底部标签栏**（通知 / 收藏 / 统计 / 设置）+ 大点击区 + 刘海屏安全区适配；
  电脑上自动变成**顶部胶囊标签栏 + 居中窄栏**（通知流每天一两条，宽栏反而难读长标题）
- **搜索**标题关键词（退课 / 四六级 / 推免）、**按来源筛选**、按日期分组
- **收藏**与**已读**：点卡片右侧的星形图标收藏；点标题会自动标记已读，标签栏上有未读数
  —— 这两样只存本机 `localStorage`，不上传
- **跟随系统的深色模式**，右上角的太阳 / 月亮矢量图标可手动切换（选择记在本机）
- 顶栏 **刷新** 会去拉 `docs/dashboard-data.json` 取最新（不必等页面重新构建）
- 零依赖：内联 CSS + 原生 JS，不引任何 CDN；`sw.js` 只做外壳缓存 + 数据"网络优先、离线回落"
- 原始数据也放了一份：`docs/dashboard-data.json`，自己做图表、接别的工具随便用

本地重建：`npm run dashboard`（产物是 `docs/index.html` + `docs/dashboard-data.json` + `docs/version.json`）。

### 网页版打不开？（最常见的原因：Pages 被停用）

网页版外壳（`docs/index.html`）**只有 `github.io` 这一个来源**——数据有四个镜像，外壳没有。所以
`https://yang-yin734.github.io/notice-radar-site/` 一旦整站 404，就是"别人电脑全打不开"。

**最坑的一点：在自己电脑上可能看起来是好的。** 因为 `sw.js` 把外壳缓存了，本机断网也能打开旧页面，
只有**没有缓存的电脑**会看到 404。所以判断"是不是真挂了"要用别的设备，或者硬刷新一次（清除缓存重载）。

按顺序排查：

1. **整站 404（连 GitHub 的 404 页面都没有本站内容）** —— Pages 被停用了。一条命令重新打开：

   ```bash
   node tools/enable-pages.ts          # 本机跑：自动读 git 凭据、重新打开、等构建、自己验证
   # 或者手写一次 API 调用（token 需要 classic repo 权限）
   curl -sS -X POST -H "Authorization: Bearer $TOKEN" -H 'Accept: application/vnd.github+json' \
     https://api.github.com/repos/Yang-Yin734/notice-radar/pages \
     -d '{"source":{"branch":"main","path":"/docs"}}'
   ```

2. **站点在、但版本是旧的** —— Pages 没跟上最新构建，等一两分钟；还不行看 Actions 里的
   `pages build and deployment` 那一次跑成什么样。
3. **只有你这台电脑/这个网络打不开** —— `github.io` 在国内经常不通，换网络，或先用应急入口
   <https://raw.githack.com/Yang-Yin734/notice-radar/main/docs/index.html>（html 直出）。
   注意应急入口是**另一个域名**，离线缓存/"添加到主屏幕"用不了，能正常上网时还是回到 `github.io` 那个。

**这套东西不再靠人肉发现**：`pages-watch.yml` 每 6 小时检查一次（站点 200 + 是应用外壳 + 版本与
`docs/version.json` 一致），出问题会红并在运行摘要里直接给出上面那条恢复命令。本机想手查：
`node tools/pages-watch.ts`。

### 手机上点着卡、或者主题不跟着变？

v0.11.3 之前有两个真问题，都已经修掉；如果你还在旧版本上，先硬刷新一次（拿到新外壳）：

- **点了 ☆ 或点开一条通知，整张列表会重建**（200 张卡片全部重新建 DOM），低端机上就是"按了没反应"。
  现在只改被点的那一张卡片。
- **换了深浅色，手机顶部状态栏还是原来的颜色** —— 以前只改 `html` 的 class，没改
  `color-scheme` 与 `theme-color`，看着就像"没切干净"。现在一次点击三样一起改，首帧就读主题（不会先闪白）。
- **打开页面后第 800 ms 会静默拉一次数据并重建列表**，正好撞在用户点第一下的时候。现在挪到浏览器空闲时。

关掉"省流量/低电量"再试一次仍有明显延迟，多半是 `github.io` 或镜像连不上（首屏数据是内嵌的，
所以**内容应该立刻出来**，慢的只会是右上角"刷新"那一下）——原因与排查见上一节。

## 选学校 / 选学院

网页版和 Android 应用的「设置」最上面都有一张 **学校 / 学院** 卡片，**全国 3167 所高校**都在里面：

1. **搜索学校**：校名、省份、城市、学校标识码都能搜（`成都`、`浙江`、`电子科技`、`4151010614` 都行）
2. **选一所**，再**勾选你关心的学院 / 栏目**（可多选，默认**全不选**）
3. 点 **确认切换**（有二次确认，因为这会立刻换掉整个列表）→ 列表与「刷新」从此只针对这所学校

关键词为空时给的是「已接入 + 重点高校」，不是把 3167 所全倒出来 —— 名单是用来搜的，不是用来翻的。
**重点** = 教育部的官方「双一流」名单（144 所，2022 年第二轮）∪ 人工挑选的知名高校，共 196 所；
列表里会给双一流 / 民办打上标签。偏好只存本机（网页版 `localStorage`，应用 `SharedPreferences`），不上传。
网页版还能用深链 `https://yang-yin734.github.io/notice-radar-site/#school` 直接打开选择器。

几条刻意的设计（都是为了避免"看起来能用、其实在骗人"）：

| 设计 | 为什么 |
|---|---|
| **目录不撒谎**：3167 所里只有电子科技大学是 `active`（真抓过、能出通知），其余一律 `pending` | 点 `pending` 的学校会明确说"还没接入"，并给一条**带校名预填的「申请接入」直达 issue** —— 需求直接变成 issue，而不是让用户干看着 |
| **勾了学院才显示**：选过学校却一个学院都没勾 → 列表提示你去勾 | 这是产品要求，不擅自"贴心"地显示全部；**没主动选过学校的老用户完全不受影响** |
| **学院列表以配置为准**，不从"已有条目"里推 | 某个栏目当前 0 条（研究生院近期没发通知）也照样选得到，不会从选择列表里消失 |
| **应用断网也能选**：`assets/data/schools/**` 随 APK 打包 | 冷启动先恢复"上次那所学校"的缓存/内置数据，不会因为重启悄悄变回默认学校 |

名单从哪来：**教育部《全国高等学校名单》**（截至 2025-06-20，共 3167 所 = 本科 1365 + 高职专科 1554 + 成人 248）。
`tools/moe-refresh.mjs` 抓官方 `.xls` 附件、转成 `config/schools/directory.tsv` 并与页面公布的总数逐项对账；
列含义、刷新命令、核对方式见 **[config/schools/README.md](config/schools/README.md)**。

`node tools/build-schools.mjs` 再把这份名单与已发布的 `docs/dashboard-data.json` 组织成产物
（**不碰抓取与推送链路**）：

| 文件 | 内容 |
|---|---|
| `docs/data/schools/index.json` | 全部 3167 所的目录：校名 / 省份 / 城市 / 层次 / 重点标记 / 状态 / 学院列表 |
| `docs/data/schools/<学校id>.json` | **已接入**学校的通知（按学院 / 栏目分组，条目带 `unit` 字段） |
| `config/schools/directory.tsv` | 官方名单原始数据（多带主管部门与备注），刷新用 |
| `config/schools/curated.json` | 人工维护：重点高校的短 id 与拼音、简称 |
| `config/schools/tags.json` | 机器生成：教育部「双一流」标签（147 所名单里 144 所能对上官方名单） |

## 在应用里更新

![设置页](docs/app-settings.png)

**想暂停推送**：改配置里的 `notify`（留空数组即什么都不发），或直接禁用 poll / poll-math 工作流
（那样连抓取都不做）。**手机端的系统通知**是应用自己的开关：「设置 → 后台提醒」。开了之后由 WorkManager
每 30 分钟在后台比对一次，有新通知直接落通知栏 —— 不用第三方推送服务，也不用在手机上存任何令牌。
（早期靠改仓库变量 `PUSH_ENABLED` 的那套需要你在手机里存 GitHub 令牌，代价太大，已在 v0.11.0 连同第三方通道一起移除。）

**应用内更新提示**：`docs/version.json` 是版本清单（构建时写入，`sw.js` 对它走"网络优先"，所以永远是最新的）。
应用每次打开、以及点「设置 → 检查更新」时会比对版本：

- **网页/PWA 版**：Service Worker 检测到新版外壳 → 顶部出现「有新版本，点右侧立即生效」→ 点一下 `skipWaiting` + 刷新
- **APK 版**：检测到线上版本更高 → 顶部提示「有新版本 → 下载新安装包」（APK 用同一把密钥签名，可直接覆盖安装）
- 通知**内容**本身始终实时（每次打开都拉 `dashboard-data.json`），不必为此重装

## 通知频次统计

![统计页](docs/app-stats.png)

应用「统计」页与命令行 `radr stats` 用同一份归档算：总览（累计 / 最近 7 天 / 最近 30 天 / 有新增天数 / 单日最多 / 覆盖来源）、
最近 14 天与 12 周趋势、按来源、**按标签**、**星期分布**（学校习惯哪天发通知）。

```bash
npm run stats                                  # 终端报告（带条形图）
node src/cli.ts stats --json=stats.json        # 同时导出 JSON
```

## 适配器市场：谁维护哪个学校

`config/schools/registry.json` 登记每个学校预设的**维护者**、状态（`verified` / `community` / `broken`）
与最后验证日期：

```bash
npx notice-radar schools
```

CI 会拦住三种让"市场"和现实脱节的情况：登记的预设文件不存在、`config/schools/` 下有**没登记的野生预设**、
`sources` 数量与主预设对不上。字段说明、接手失效学校的流程见 [docs/adapters.md](docs/adapters.md)。

## iOS（iPhone / iPad）

iOS **没有**"下载安装包直接装"这回事，Apple 只允许两条路，详见 [docs/ios.md](docs/ios.md)：

| 方式 | 需要什么 | 现在能用吗 |
|---|---|---|
| **Safari → 分享 → 添加到主屏幕**（推荐） | 什么都不用 | ✅ 立即可用：独立图标、全屏、可离线、永不过期 |
| App Store / TestFlight | Apple 开发者账号（$99/年）+ Mac + 签名证书 | ❌ 本项目没有账号，无法签名 |
| 侧载未签名 IPA（AltStore/Sideloadly） | 一台 Mac 或 Windows + 你自己的 Apple ID | ⚠️ 可行但每 7 天要重新签名，体验远不如上面那条 |

应用里会认 UA：**Android 提示下载 APK，iOS 提示"添加到主屏幕"**，文案与步骤都不同。

## 推送通道

项目**不内置任何第三方推送服务**（要注册、要扫码、密钥还容易过期）。留给你的是三条通用通道，
默认一个都不开；想收通知就把凭据放在环境变量 / Actions secrets 里：

| 通道 | 配置 | 凭据 | 说明 |
|---|---|---|---|
| 通用 webhook | `type: webhook` + `url` 或 `urlEnv` | `NOTICE_RADAR_WEBHOOK`（或 `urlEnv` 指定的名字） | 飞书/钉钉/自建服务都行；POST `{title, markdown}` |
| 邮件 | `type: email` | `SMTP_URL`（或 `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS`）+ `MAIL_TO`/`MAIL_FROM` | 需要 `npm i nodemailer`；同时发纯文本与 HTML（链接可点） |
| stdout | `type: stdout` | 无 | 只打印到终端（本地调试用；它永远"成功"，所以不算真正的通道） |

`notify: []` 或完全不写 `notify` = 什么都不推，只进归档与仪表盘。

逐条验证：

```bash
radr test-notify                    # 测所有启用的通道
radr test-notify --channel=email    # 只测某一条（webhook/email/stdout）
```

没配任何远端通道时它会打印"没有东西可测"并跳过（退出码 0）——这样 CI 不会因为你"没配推送"而变红。

结果同时写进 `data/last-notify.json`（凭据已脱敏），可以从提交记录里查证 —— 比翻 Actions 日志方便得多。
推送失败时会尽量说人话：缺哪个环境变量、地址格式不对等；网络抖动会自动重试两次。

> 说明：历史上内置过 Server酱（转发到微信）、WxPusher、企业微信等"微信授权"类通道。
> WxPusher / 企业微信在 v0.10.4 移除；**Server酱在 v0.11.0 移除**——项目中不再有任何第三方推送服务。
> 配置里再写这些类型会被校验**明确挡下**并提示改用什么（静默忽略会让人以为"配好了却收不到"）。

## 一起开发：改动怎么进 `main`

`main` 是受保护分支：共同开发者用 **Write** 权限在自己的分支上开发、开 PR，**合并必须由所有者审批**
（至少 1 个来自 CODEOWNERS 的批准 + `test` 检查绿 + 讨论全部解决）。定时抓取机器人的状态提交走白名单。
完整流程、分支命名、发版与回滚约定见 [docs/collaboration.md](docs/collaboration.md)。

## 许可

[MIT](LICENSE)
