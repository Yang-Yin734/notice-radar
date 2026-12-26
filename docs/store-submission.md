# Android 商店分发与提交指南

本文说明如何将 **校园通知雷达（`io.github.yangyin734.noticeradar`）** 提交到 **IzzyOnDroid** 与 **F-Droid 官方主库**，以及酷安等国内商店的前置要求。

---

## 一、工程已内置的合规改造

- **双变体隔离（`direct` / `fdroid`）**：定义于 `android/app/build.gradle`，共享同一 `applicationId`。
  - `direct`（GitHub Release / 公开站点分发）：保留国内更新镜像、应用内更新检查与前台 APK 下载。
  - `fdroid`（商店分发）：编译期 `BuildConfig.ENABLE_SELF_UPDATE = false`；`android/app/src/fdroid/AndroidManifest.xml` 移除 `REQUEST_INSTALL_PACKAGES`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_DATA_SYNC` 与 `UpdateDownloadService`；`android/app/src/fdroid/res/xml/network_security_config.xml` 禁用一切明文 HTTP。
- **去除加密依赖元数据块**：`android/app/build.gradle` 已配置 `dependenciesInfo { includeInApk = false; includeInBundle = false }`。
- **确定性版本号**：`tools/android-version.mjs` 按 `major * 100000 + minor * 1000 + patch` 计算 `versionCode`（如 `0.20.1` → `20001`），不再依赖 CI `github.run_number`。
- **标准 Fastlane 元数据**：位于 `fastlane/metadata/android/{zh-CN,en-US}/`（标题、简介、详情、更新日志、图标与 3 张手机截图）。
- **零闭源依赖**：无广告、无追踪器、无 Firebase / GMS。

---

## 二、提交到 IzzyOnDroid（最快，通常 1–3 天）

IzzyOnDroid 直接抓取 GitHub Releases 的 APK，并自动读取本仓库的 Fastlane 元数据。

1. 打开 <https://gitlab.com/IzzyOnDroid/repo/-/issues/new>（或按仓库最新指引提交收录请求）。
2. 复制以下模板（按最新版本号核对）：

```markdown
### App submission: Notice Radar (`io.github.yangyin734.noticeradar`)

- **Source repository**: https://github.com/Yang-Yin734/notice-radar
- **Releases**: https://github.com/Yang-Yin734/notice-radar/releases
- **License**: MIT
- **Category**: Reading / Internet
- **Metadata**: Fastlane structure included in `fastlane/metadata/android/{zh-CN,en-US}/`
- **Notes**:
  - Pure native Kotlin + Jetpack Compose app, zero ads, zero trackers, no Firebase/GMS.
  - `dependenciesInfo { includeInApk = false; includeInBundle = false }` is already configured.
  - A dedicated `fdroid` flavor without `REQUEST_INSTALL_PACKAGES` or cleartext HTTP exceptions is also provided for F-Droid source builds.
```

> 提示：IzzyOnDroid 默认抓取 GitHub Release 资产中的签名 APK（即 CI 构建的 `direct` 包）。若审校方提出去掉 `REQUEST_INSTALL_PACKAGES` 或明文 HTTP 例外，可在 `.github/workflows/android.yml` 中额外上传一份签名的 `notice-radar-fdroid.apk` 并指向它。

---

## 三、提交到 F-Droid 官方主库（2–6 周）

F-Droid 官方构建机会从 Git tag 拉取源码并自行构建 `fdroid` 变体。

1. 确保目标版本（如 `v0.20.1`）已打 tag 并推到公开仓库，且包含本目录的 Fastlane 元数据与双变体改造。
2. Fork <https://gitlab.com/fdroid/fdroiddata>，新建分支。
3. 将本仓库的 [io.github.yangyin734.noticeradar.yml](../deploy/fdroid/io.github.yangyin734.noticeradar.yml) 复制到 `fdroiddata` 的 `metadata/io.github.yangyin734.noticeradar.yml`（并按 `fdroiddata` 要求确认 `commit` 字段指向对应 release tag）。
4. 运行 `fdroid lint io.github.yangyin734.noticeradar`（如本地装有 `fdroidserver`）并向 `fdroid/fdroiddata` 提交 Merge Request。
5. 若 F-Droid 构建环境默认未预装 Node.js，在 YAML 的 `Builds` 条目里按官方指引补充 `srclibs` 或 `sudo: apt-get install -y nodejs`（`prepare-android-assets.mjs` 仅用 Node 内置 `fs`/`path`，无需 `npm install`）。

---

## 四、后续发版同步清单

每次发布新版本时：

1. 修改 `package.json`（及 `package-lock.json`）里的 `version`。
2. 运行 `node tools/android-version.mjs`，自动把 `versionName` 与确定性 `versionCode` 写入 `android/app/build.gradle`。
3. 新增 `fastlane/metadata/android/zh-CN/changelogs/<versionCode>.txt` 与 `en-US/changelogs/<versionCode>.txt`（每份 ≤ 500 字节）。
4. 同步更新 `deploy/fdroid/io.github.yangyin734.noticeradar.yml` 中的 `CurrentVersion` / `CurrentVersionCode` / `versionName` / `versionCode` / `commit`。
5. 跑 `npm test` 确认 `tests/android-distribution.test.ts` 全绿后再提交推送。

---

## 五、附录：后续若要上架酷安（CoolApk）的前置要求

本次方案暂未改动启动流程与隐私弹窗，未来若计划上架酷安，需额外完成：

1. **本人实名认证**：注册酷安个人开发者账号。
2. **工信部 APP 备案（强制）**：准备国内服务器接入商（如腾讯云）+ **已 ICP 备案域名** + 包名 + 签名公钥 + 证书指纹（MD5/SHA-256），获批备案号后酷安才允许上架。
3. **隐私合规改造**：发布公开可访问的静态 HTML 隐私政策页面，并在 `MainActivity` 增加首次启动隐私同意弹窗（用户点「同意」前禁止联网与启动 WorkManager）。
