package io.github.yangyin734.noticeradar

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit

/**
 * 后台提醒：WorkManager 定期拉一次数据，发现"没读过、也没提醒过"的条目就弹一条系统通知。
 *
 * 三条底线（这个应用的性格就是"别吵"）：
 *   1. 一次刷新只发一条汇总通知，不是一条通知一个弹窗；
 *   2. 读过的不再提醒，提醒过的不再提醒（两套集合分开记）；
 *   3. 默认关闭，关掉就 cancelUniqueWork，不留在后台偷偷跑。
 */
object NoticeNotify {
    const val CHANNEL_ID = "new-notice"
    const val ACTION_OPEN_UPDATE = "io.github.yangyin734.noticeradar.OPEN_UPDATE"
    private const val UNIQUE_WORK = "notice-radar-poll"
    private const val CHECK_NOW_WORK = "notice-radar-check-now"
    internal const val MANUAL_CHECK = "manual-check"
    private const val NOTIFY_ID = 3401
    private const val TEST_NOTIFY_ID = 3403
    private const val UPDATE_CHANNEL_ID = "app-update"
    private const val UPDATE_NOTIFY_ID = 3402

    internal suspend fun checkAppUpdate(ctx: Context, store: Store) {
        if (!canPost(ctx, UPDATE_CHANNEL_ID)) return
        val version = withContext(Dispatchers.IO) { store.remoteVersion() } ?: return
        if (compareVersions(version, store.appVersion()) <= 0) return
        if (store.dismissedUpdateVersion == version) return

        val prefs = ctx.getSharedPreferences("app-update-notifications", Context.MODE_PRIVATE)
        if (prefs.getString("last-version", null) == version) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = ctx.getSystemService(NotificationManager::class.java) ?: return
            manager.createNotificationChannel(
                NotificationChannel(UPDATE_CHANNEL_ID, "应用更新", NotificationManager.IMPORTANCE_DEFAULT),
            )
            if (manager.getNotificationChannel(UPDATE_CHANNEL_ID)?.importance == NotificationManager.IMPORTANCE_NONE) return
        }

        val intent = Intent(ctx, MainActivity::class.java).apply {
            action = ACTION_OPEN_UPDATE
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pending = PendingIntent.getActivity(
            ctx, UPDATE_NOTIFY_ID, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(ctx, UPDATE_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notice)
            .setContentTitle("校园通知雷达 $version 可更新")
            .setContentText("打开应用查看并下载新版")
            .setContentIntent(pending)
            .setAutoCancel(true)
            .build()
        if (runCatching { NotificationManagerCompat.from(ctx).notify(UPDATE_NOTIFY_ID, notification) }.isSuccess) {
            prefs.edit().putString("last-version", version).apply()
        }
    }

    /** SharedPreferences 里最多留多少个已通知 id，防止无限增长 */
    // 与服务端归档上限 3000 对齐；低于归档容量会把仍在列表里的旧 ID 挤掉，导致重复提醒。
    const val MAX_IDS = 3000

    fun ensureChannel(ctx: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val mgr = ctx.getSystemService(NotificationManager::class.java) ?: return
        if (mgr.getNotificationChannel(CHANNEL_ID) != null) return
        mgr.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "新通知", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "学校官网出了新通知时提醒一次"
            },
        )
    }

    /** Android 13+ 没授权就发不出去，调用方要先请求权限 */
    fun canPost(ctx: Context, channelId: String = CHANNEL_ID): Boolean =
        (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED) &&
            NotificationManagerCompat.from(ctx).areNotificationsEnabled() &&
            (Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
                ctx.getSystemService(NotificationManager::class.java)
                    ?.getNotificationChannel(channelId)?.importance != NotificationManager.IMPORTANCE_NONE)

    fun schedule(ctx: Context, enabled: Boolean) {
        val wm = WorkManager.getInstance(ctx)
        if (!enabled) {
            wm.cancelUniqueWork(UNIQUE_WORK)
            wm.cancelUniqueWork(CHECK_NOW_WORK)
            return
        }
        ensureChannel(ctx)
        // 30 分钟是"够快"与"别烧电"的折中；系统仍可能因省电策略把它往后挪，所以文案里不承诺准时
        val request = PeriodicWorkRequestBuilder<NoticeWorker>(30, TimeUnit.MINUTES)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        wm.enqueueUniquePeriodicWork(UNIQUE_WORK, ExistingPeriodicWorkPolicy.UPDATE, request)
    }

    fun checkNow(ctx: Context) {
        val request = OneTimeWorkRequestBuilder<NoticeWorker>()
            .setInputData(workDataOf(MANUAL_CHECK to true))
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(ctx).enqueueUniqueWork(CHECK_NOW_WORK, ExistingWorkPolicy.KEEP, request)
    }

    /**
     * 发一条汇总通知。挑最靠前的三条列出来，其余只在标题里计数——正文里塞不下也不该塞。
     */
    internal fun post(ctx: Context, picks: List<Notice>, total: Int): Boolean {
        if (picks.isEmpty()) return false
        val title = if (total == 1) "有 1 条新通知" else "有 $total 条新通知"
        val lines = picks.take(3).map { "· ${it.sourceName}：${it.title}" }
        val clip = if (total > picks.take(3).size) "\n（另有 ${total - picks.take(3).size} 条，打开查看）" else ""
        return sendNotice(ctx, NOTIFY_ID, title, picks.first().title, lines.joinToString("\n") + clip)
    }

    fun postTest(ctx: Context): Boolean = sendNotice(
        ctx, TEST_NOTIFY_ID, "校园通知雷达 · 测试通知",
        "这是一条测试消息，用于检查手机是否能显示提醒。",
    )

    private fun sendNotice(ctx: Context, id: Int, title: String, body: String, detail: String? = null): Boolean {
        ensureChannel(ctx)
        if (!canPost(ctx)) return false
        val intent = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or
            (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
        val pending = PendingIntent.getActivity(ctx, id, intent, flags)

        val built = NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notice)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(detail ?: body))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        return runCatching { NotificationManagerCompat.from(ctx).notify(id, built) }.isSuccess
    }
}

class NoticeWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    companion object {
        private val deliveryLock = Mutex()
    }

    override suspend fun doWork(): Result {
        val store = Store(applicationContext)
        if (!store.notifyEnabled) return Result.success()
        // 公告提醒优先完成，版本镜像慢时不会拖住系统通知。
        val result = deliveryLock.withLock { checkNotices(store) }
        if (store.notifyEnabled) NoticeNotify.checkAppUpdate(applicationContext, store)
        return result
    }

    private suspend fun checkNotices(store: Store): Result {
        fun report(message: String) {
            store.completeReminderCheck(message, inputData.getBoolean(NoticeNotify.MANUAL_CHECK, false))
        }
        // 拉数据这一步是阻塞 IO（HttpURLConnection），挪到 IO 线程
        val schoolId = store.schoolId
        val schoolFile = store.schoolFile
        val units = store.schoolUnits()
        val startSince = store.notifySince
        if (!store.notifyEnabled) return Result.success()
        if (!NoticeNotify.canPost(applicationContext)) {
            report("系统禁用了通知权限或「新通知」频道")
            return Result.success()
        }
        if (schoolId.isNotEmpty() && (schoolFile.isEmpty() || units.isEmpty())) {
            report("没有可检查的栏目，请在「学校 / 学院」至少勾选一项")
            return Result.success()
        }
        val fetched = withContext(Dispatchers.IO) {
            if (schoolId.isNotEmpty()) store.refreshSchool(schoolFile, onlineOnly = true)
            else store.refresh(preferLatest = true)
        }
        if (!store.notifyEnabled || schoolId != store.schoolId || schoolFile != store.schoolFile ||
            units != store.schoolUnits() || startSince != store.notifySince
        ) return Result.success()
        if (fetched == null) {
            report("在线快照不可用，等待网络恢复后重试")
            return Result.retry()
        }
        val snapshot = fetched.first

        val visible = if (schoolId.isEmpty()) snapshot.items else snapshot.items.filter { unitOf(it) in units }
        val scope = notificationScope(schoolId, schoolFile, units)
        var since = store.notifySince
        if (store.notifyScope != scope) {
            // 旧版已开启提醒但没有起点时间：只在升级后的第一轮建立静默基线。
            if (since.isEmpty()) {
                since = snapshot.generatedAt
                store.notifySince = since
                store.saveNotified(visible.sortedBy { it.firstSeenAt }.map { it.id }.takeLast(NoticeNotify.MAX_IDS).toSet())
                store.notifyScope = scope
                report("已建立提醒基线，等待此后采集到的新公告")
                return Result.success()
            }
            // 新开启或换校：保留开启之后、首次后台运行之前发现的新条目。
            store.saveNotified(emptySet())
            store.notifyScope = scope
        }

        val notified = store.notifiedIds()
        val read = store.readIds()
        val fresh = visible.filter { isFreshSince(it.firstSeenAt, since) && it.id !in notified && it.id !in read }

        // 只取最新的几条做汇总；剩下的靠记账静默带过，避免第一次开启时几十条糊一脸
        val picks = fresh.sortedByDescending { it.date }.take(3)
        if (picks.isNotEmpty() && !NoticeNotify.post(applicationContext, picks, fresh.size)) {
            // 权限、频道或系统服务阻止发送时，不把通知记成已送达；下轮仍可再试。
            report("系统未接受通知，请检查通知权限与频道")
            return Result.success()
        }

        // 记账：按首次发现时间保留归档窗口内最近的 ID，避免列表按日期倒序时误留最老的一批。
        val merged = (notified + visible.sortedBy { it.firstSeenAt }.map { it.id }).toList()
            .takeLast(NoticeNotify.MAX_IDS)
            .toSet()
        store.saveNotified(merged)
        val seen = visible.maxOfOrNull { it.firstSeenAt }?.takeIf { it.isNotBlank() }
            ?.replace("T", " ")?.take(16)
        val outcome = when {
            fresh.isNotEmpty() -> "已向系统提交 ${fresh.size} 条新公告"
            visible.isEmpty() -> "线上快照暂无已选栏目公告"
            else -> "没有需要提醒的新公告"
        }
        report(outcome + "（${fetched.second}" + (seen?.let { " · 最新入库 $it UTC" } ?: "") + "）")
        return Result.success()
    }
}
