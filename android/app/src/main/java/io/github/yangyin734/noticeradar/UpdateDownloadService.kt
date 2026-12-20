package io.github.yangyin734.noticeradar

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.Process
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import java.io.File
import kotlinx.coroutines.CancellationException

/**
 * 更新下载状态：下载活在前台服务里，界面只是观察者。
 *
 * 以前下载绑在 Composable 的 rememberCoroutineScope 上：切页面协程被取消、
 * 切后台进程被系统回收，进度就停了。现在状态放这里，界面切走再回来
 * 重新点「应用内更新」即可接上同一任务的进度；下载本身不依赖界面存活。
 */
object UpdateDownloadState {
    sealed interface Status {
        data object Idle : Status
        data class Running(val version: String, val progress: Int) : Status
        data class Done(val version: String, val path: String) : Status
        data class Failed(val version: String, val message: String) : Status
    }

    @Volatile
    var status: Status = Status.Idle
        private set

    @Synchronized
    fun set(next: Status) {
        status = next
    }

    /** 同版本正在下载时不重复启动，调用方改为接上现有任务。 */
    fun shouldStart(current: Status, version: String): Boolean =
        current !is Status.Running || current.version != version
}

/**
 * 前台服务下载更新包：切页面、切后台、锁屏都继续，通知栏显示进度。
 *
 * 下载与校验仍走 UpdateInstaller.downloadDirect（广州镜像优先、官方兜底、
 * sha256 校验不变），本服务只负责让它在后台活着并把进度/结果告诉用户。
 */
class UpdateDownloadService : Service() {

    @Volatile
    private var cancelled = false

    @Volatile
    private var worker: Thread? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_CANCEL) {
            cancelled = true
            return START_NOT_STICKY
        }
        val url = intent?.getStringExtra(EXTRA_URL)
        val version = intent?.getStringExtra(EXTRA_VERSION)
        if (url.isNullOrEmpty() || version.isNullOrEmpty()) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (worker?.isAlive == true) return START_STICKY

        cancelled = false
        ensureChannel()
        startForegroundCompat(progressNotification(version, -1))
        worker = Thread({ runDownload(url, version) }, "update-download").apply {
            isDaemon = true
            start()
        }
        return START_STICKY
    }

    private fun runDownload(url: String, version: String) {
        var lastShown = -2
        try {
            val file = UpdateInstaller.downloadDirect(applicationContext, url, version) { pct ->
                if (cancelled) throw CancellationException("用户取消下载")
                UpdateDownloadState.set(UpdateDownloadState.Status.Running(version, pct))
                if (pct != lastShown) {
                    lastShown = pct
                    runCatching {
                        NotificationManagerCompat.from(this)
                            .notify(NOTIFY_ID, progressNotification(version, pct))
                    }
                }
            }
            UpdateDownloadState.set(UpdateDownloadState.Status.Done(version, file.absolutePath))
            stopForegroundCompat()
            postDone(version, file)
            // 用户还在应用里时直接调起安装器；已切后台则靠通知点按安装
            // （后台启动 Activity 受系统限制，不硬闯）。
            if (appInForeground()) runCatching { UpdateInstaller.install(applicationContext, file) }
        } catch (e: CancellationException) {
            UpdateDownloadState.set(UpdateDownloadState.Status.Idle)
            stopForegroundCompat()
        } catch (e: Exception) {
            val message = e.message ?: "下载失败"
            UpdateDownloadState.set(UpdateDownloadState.Status.Failed(version, message))
            stopForegroundCompat()
            postFailed(version, message)
        } finally {
            worker = null
            stopSelf()
        }
    }

    private fun progressNotification(version: String, progress: Int): Notification {
        val openApp = PendingIntent.getActivity(
            this, NOTIFY_ID,
            Intent(this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val cancel = PendingIntent.getService(
            this, NOTIFY_ID + 10,
            Intent(this, UpdateDownloadService::class.java).setAction(ACTION_CANCEL),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notice)
            .setContentTitle("正在下载更新 v$version")
            .setContentText(if (progress >= 0) "已下载 $progress%，切后台也会继续" else "正在连接下载服务器…")
            .setProgress(100, progress.coerceAtLeast(0), progress < 0)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openApp)
            .addAction(0, "取消下载", cancel)
            .build()
    }

    private fun postDone(version: String, file: File) {
        val installIntent = if (UpdateInstaller.canInstall(this)) {
            UpdateInstaller.installIntent(this, file)
        } else {
            null
        }
        val target = installIntent ?: Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val pending = PendingIntent.getActivity(
            this, DONE_NOTIFY_ID, target,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notice)
            .setContentTitle("更新 v$version 已下载完成")
            .setContentText(if (installIntent != null) "点按安装" else "打开应用完成安装授权")
            .setContentIntent(pending)
            .setAutoCancel(true)
            .build()
        runCatching { NotificationManagerCompat.from(this).notify(DONE_NOTIFY_ID, notification) }
    }

    private fun postFailed(version: String, message: String) {
        val pending = PendingIntent.getActivity(
            this, DONE_NOTIFY_ID,
            Intent(this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notice)
            .setContentTitle("更新 v$version 下载失败")
            .setContentText(message)
            .setContentIntent(pending)
            .setAutoCancel(true)
            .build()
        runCatching { NotificationManagerCompat.from(this).notify(DONE_NOTIFY_ID, notification) }
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) == null) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "更新下载", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "应用内更新的下载进度"
                },
            )
        }
    }

    private fun startForegroundCompat(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFY_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIFY_ID, notification)
        }
    }

    private fun stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
    }

    private fun appInForeground(): Boolean {
        val manager = getSystemService(ActivityManager::class.java) ?: return false
        return manager.runningAppProcesses?.any {
            it.pid == Process.myPid() &&
                it.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
        } == true
    }

    companion object {
        private const val CHANNEL_ID = "app-update-download"
        private const val NOTIFY_ID = 3405
        private const val DONE_NOTIFY_ID = 3406
        private const val ACTION_CANCEL = "io.github.yangyin734.noticeradar.CANCEL_UPDATE_DOWNLOAD"
        private const val EXTRA_URL = "url"
        private const val EXTRA_VERSION = "version"

        /** 启动（或接上）指定版本的后台下载；同版本已在下载时不重复启动。 */
        fun start(context: Context, url: String, version: String) {
            if (!UpdateDownloadState.shouldStart(UpdateDownloadState.status, version)) return
            UpdateDownloadState.set(UpdateDownloadState.Status.Running(version, -1))
            val intent = Intent(context, UpdateDownloadService::class.java)
                .putExtra(EXTRA_URL, url)
                .putExtra(EXTRA_VERSION, version)
            ContextCompat.startForegroundService(context, intent)
        }
    }
}
