package io.github.yangyin734.noticeradar

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException
import java.net.URL
import kotlinx.coroutines.CancellationException
import org.json.JSONObject

/**
 * 应用内更新：把 APK 下载到应用私有目录，再调起系统安装器。
 *
 * 目的是解决"每次都要自己去 GitHub 下载再安装"——
 * 现在流程是：应用发现新版本 → 点「应用内更新」→ 应用自己下载 → 系统弹安装确认。
 *
 * 下载跑在前台服务（UpdateDownloadService）里，切页面/切后台/锁屏都继续；
 * 本对象的 download() 只是启动服务并接上它的进度，界面被销毁不影响下载。
 *
 * 说明（诚实）：Android 不允许应用静默安装自己的更新，**用户必须点一次系统弹出的"安装"**
 * （除非 root 或设备管理员），这一步无法绕过，也不该绕过。
 */
object UpdateInstaller {

    /** 下载目录：应用私有 cache，不需要任何存储权限 */
    private fun updateDir(context: Context): File = File(context.cacheDir, "updates").apply { mkdirs() }

    /**
     * 启动后台下载并等它完成，期间把进度转发给界面。
     *
     * 界面切走时调用方协程被取消也无妨：下载在前台服务里继续，
     * 回来再点一次会接上同一任务（或直接拿到已下载好的包）。
     */
    fun download(context: Context, url: String, version: String, onProgress: (Int) -> Unit): File {
        val done = UpdateDownloadState.status as? UpdateDownloadState.Status.Done
        if (done?.version == version && File(done.path).exists()) {
            onProgress(100)
            return File(done.path)
        }
        UpdateDownloadService.start(context.applicationContext, url, version)
        var lastSent = Int.MIN_VALUE
        while (true) {
            when (val status = UpdateDownloadState.status) {
                is UpdateDownloadState.Status.Running -> {
                    if (status.version == version && status.progress != lastSent) {
                        lastSent = status.progress
                        onProgress(status.progress)
                    }
                }
                is UpdateDownloadState.Status.Done -> {
                    if (status.version == version) {
                        onProgress(100)
                        return File(status.path)
                    }
                }
                is UpdateDownloadState.Status.Failed -> {
                    if (status.version == version) throw IOException(status.message)
                }
                UpdateDownloadState.Status.Idle -> throw IOException("下载已取消")
            }
            Thread.sleep(200)
        }
    }

    /**
     * 真正的下载（只在前台服务里调用）。
     *
     * 只接受公开发布清单中与所选版本一致的安装包。
     * 信任锚是官方站点 HTTPS 的 version.json（版本 + sha256 从这里取）；
     * APK 字节优先从国内镜像（广州节点，明文 HTTP）下载、官方站点兜底，
     * 两条路都过 ApkDownload 的 sha256 校验，镜像被篡改也装不上。
     */
    fun downloadDirect(context: Context, url: String, version: String, onProgress: (Int) -> Unit): File {
        val officialApk = "$SITE_BASE/notice-radar.apk"
        val mirrorApk = "$UPDATE_MIRROR_BASE/notice-radar.apk"
        require(url == mirrorApk || url == officialApk) { "安装包地址与官方发布地址不一致" }
        val raw = Net.get(bust("$SITE_BASE/version.json", slotMinutes = 1), 8_000)
            ?: throw IOException("无法读取官方更新清单，请重试")
        val manifest = JSONObject(raw)
        val sha = manifest.optString("apkSha256")
        if (manifest.optString("app") != "notice-radar" || manifest.optString("version") != version ||
            (manifest.optString("apkUrl") != officialApk && manifest.optString("apkUrl") != mirrorApk) ||
            !ApkDownload.isDigest(sha)
        ) throw IOException("官方更新清单与所选版本不一致，请重新检查更新")

        val target = File(updateDir(context), apkFileName(version))
        val apk = try {
            ApkDownload.fetch(URL("$mirrorApk?sha256=$sha"), target, sha, onProgress)
        } catch (e: CancellationException) {
            throw e // 用户取消不能触发兜底重下
        } catch (e: Exception) {
            // 镜像不可达/校验不过时回官方站点再试一次（校验标准不变）
            ApkDownload.fetch(URL("$officialApk?sha256=$sha"), target, sha, onProgress)
        }
        val header = ByteArray(2)
        apk.inputStream().use { it.read(header) }
        if (!looksLikeApk(header, apk.length())) {
            apk.delete()
            throw IOException("下载内容不是有效的安装包")
        }
        return apk
    }

    /** Android 8+ 需要用户允许"安装未知应用"；返回 true 表示已经允许。 */
    fun canInstall(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true
        return context.packageManager.canRequestPackageInstalls()
    }

    /** 跳到"安装未知应用"授权页（用户点一下允许即可）。 */
    fun openInstallPermissionSettings(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return // 这个设置页 API 26 才有
        runCatching {
            val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES)
                .setData(Uri.parse("package:${context.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        }
    }

    /** 调起系统安装器的 Intent（通知点按安装也用它）。 */
    fun installIntent(context: Context, file: File): Intent {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        return Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
    }

    /**
     * 调起系统安装器。返回 null = 已调起；否则是给用户看的说明。
     */
    fun install(context: Context, file: File): String? {
        if (!file.exists()) return "安装包不存在，请重新下载"
        if (!canInstall(context)) {
            openInstallPermissionSettings(context)
            return "请先允许本应用安装未知来源的应用（已为你打开设置），然后回来再点一次安装"
        }
        return try {
            context.startActivity(installIntent(context, file))
            null
        } catch (e: Exception) {
            "调起安装器失败：${e.message ?: "未知错误"}（可用浏览器打开下载）"
        }
    }

    /** 已下载的更新包（用于"已下载，点这里安装"）。 */
    fun downloaded(context: Context, version: String): File? {
        val f = File(updateDir(context), apkFileName(version))
        return if (f.exists() && f.length() > 500_000) f else null
    }

    /** 清掉旧的更新包（换版本时顺手清理，别让缓存越堆越大）。 */
    fun cleanOld(context: Context, keep: String) {
        val keepName = apkFileName(keep)
        updateDir(context).listFiles()?.forEach { f ->
            if (f.name != keepName && f.name.endsWith(".apk")) f.delete()
        }
    }
}
