package io.github.yangyin734.noticeradar

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.BackoffPolicy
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
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit
import java.security.MessageDigest

private fun digestNoticeKey(value: String): String = MessageDigest.getInstance("SHA-256")
    .digest(value.toByteArray())
    .joinToString("") { "%02x".format(it) }

private fun List<QueuedAnnouncement>.traceIds(): String =
    joinToString(",") { digestNoticeKey(it.id).take(12) }

/**
 * 后台提醒：WorkManager 定期拉一次数据，发现"没读过、也没提醒过"的条目就弹一条系统通知。
 *
 * 三条底线（这个应用的性格就是"别吵"）：
 *   1. 一次刷新只发一条汇总通知，不是一条通知一个弹窗；
 *   2. 读过的不再提醒，提醒过的不再提醒（两套集合分开记）；
 *   3. Android 授权只控制投递，公告采集使用独立的持久化任务。
 */
object NoticeNotify {
    const val CHANNEL_ID = "new-notice"
    internal const val LOG_TAG = "RadarNotice"
    const val ACTION_OPEN_UPDATE = "io.github.yangyin734.noticeradar.OPEN_UPDATE"
    private const val UNIQUE_WORK = "notice-radar-poll"
    private const val CHECK_NOW_WORK = "notice-radar-check-now"
    internal const val MANUAL_CHECK = "manual-check"
    private const val NOTIFY_ID = 3401
    private const val TEST_NOTIFY_ID = 3403
    private const val UPDATE_CHANNEL_ID = "app-update"
    private const val UPDATE_NOTIFY_ID = 3402
    private const val DEADLINE_CHANNEL_ID = "deadline-reminder"
    private const val DEADLINE_NOTIFY_ID = 3404

    fun isBatteryOptimizationIgnored(ctx: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        val pm = ctx.getSystemService(PowerManager::class.java) ?: return true
        return pm.isIgnoringBatteryOptimizations(ctx.packageName)
    }

    fun openBatteryOptimizationSettings(ctx: Context) {
        val target = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
        } else {
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${ctx.packageName}"))
        }
        val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${ctx.packageName}"))
        val ok = runCatching {
            ctx.startActivity(target.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.isSuccess
        if (!ok) {
            runCatching { ctx.startActivity(fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        }
    }

    fun openNotificationSettings(ctx: Context) {
        val target = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName)
        } else {
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${ctx.packageName}"))
        }
        runCatching { ctx.startActivity(target.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    internal suspend fun checkAppUpdate(ctx: Context, store: Store) {
        if (!BuildConfig.ENABLE_SELF_UPDATE) return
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

    private const val EXTRA_BATCH = "radar.notice.batch"

    fun ensureChannel(ctx: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val mgr = ctx.getSystemService(NotificationManager::class.java) ?: return
        if (mgr.getNotificationChannel(CHANNEL_ID) != null) return
        mgr.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "新通知", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "学校官网出了新通知时提醒一次"
            },
        )
        Log.i(LOG_TAG, "NOTIFICATION_CHANNEL_CREATED")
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

    fun ensureBackgroundWork(ctx: Context) {
        // 30 分钟是"够快"与"别烧电"的折中；系统仍可能因省电策略把它往后挪，所以文案里不承诺准时
        val request = PeriodicWorkRequestBuilder<NoticeWorker>(30, TimeUnit.MINUTES)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES)
            .build()
        val result = WorkManager.getInstance(ctx)
            .enqueueUniquePeriodicWork(UNIQUE_WORK, ExistingPeriodicWorkPolicy.KEEP, request).result
        result.addListener({
            if (runCatching { result.get() }.isSuccess) Log.i(LOG_TAG, "BACKGROUND_WORK_ENSURED")
            else Log.w(LOG_TAG, "BACKGROUND_WORK_REGISTRATION_FAILED")
        }, ContextCompat.getMainExecutor(ctx))
    }

    fun checkNow(ctx: Context) {
        val request = OneTimeWorkRequestBuilder<NoticeWorker>()
            .setInputData(workDataOf(MANUAL_CHECK to true))
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES)
            .build()
        WorkManager.getInstance(ctx).enqueueUniqueWork(CHECK_NOW_WORK, ExistingWorkPolicy.KEEP, request)
    }

    /**
     * 发一条汇总通知。挑最靠前的三条列出来，其余只在标题里计数——正文里塞不下也不该塞。
     */
    internal fun post(
        ctx: Context,
        batch: List<QueuedAnnouncement>,
        schools: Map<String, String>,
        watchKeywords: Collection<String> = emptyList(),
    ): Boolean {
        val first = batch.firstOrNull() ?: return false
        val ordered = if (watchKeywords.isEmpty()) batch else batch.sortedByDescending { ann ->
            watchKeywords.any { kw ->
                val needle = kw.trim().lowercase()
                needle.isNotEmpty() && ann.title.lowercase().contains(needle)
            }
        }
        val entries = ordered.map { ann ->
            val mark = if (watchKeywords.any { kw ->
                val needle = kw.trim().lowercase()
                needle.isNotEmpty() && ann.title.lowercase().contains(needle)
            }) "★ " else ""
            "$mark${schools[ann.school] ?: ann.school} · ${ann.title}"
        }
        val key = digestNoticeKey(ordered.map { it.id }.sorted().joinToString("\u0000"))
        val manager = ctx.getSystemService(NotificationManager::class.java)
        if (manager?.activeNotifications?.any {
            it.id == NOTIFY_ID && it.notification.extras.getString(EXTRA_BATCH) == key
        } == true) return true
        val top = ordered.first()
        return sendNotice(
            ctx, NOTIFY_ID, "校园通知雷达 · 新公告", entries.first(),
            entries.joinToString("\n"), notificationOriginalUrl(top.url) ?: notificationOriginalUrl(first.url), key,
        )
    }

    internal fun checkDeadlines(ctx: Context, store: Store, scopedItems: List<Notice>) {
        if (!canPost(ctx, DEADLINE_CHANNEL_ID) || scopedItems.isEmpty()) return
        val muted = store.muteKeywords
        val visible = scopedItems.filter { muted.isEmpty() || !matchesAnyKeyword(it, muted) }
        val candidates = dueReminderCandidates(visible, beijingTodayYmd(), store.remindedDeadlines())
        if (candidates.isEmpty()) return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val mgr = ctx.getSystemService(NotificationManager::class.java) ?: return
            if (mgr.getNotificationChannel(DEADLINE_CHANNEL_ID) == null) {
                mgr.createNotificationChannel(
                    NotificationChannel(DEADLINE_CHANNEL_ID, "截止日提醒", NotificationManager.IMPORTANCE_DEFAULT),
                )
            }
            if (mgr.getNotificationChannel(DEADLINE_CHANNEL_ID)?.importance == NotificationManager.IMPORTANCE_NONE) return
        }

        val shown = candidates.take(3)
        val lines = shown.map { c ->
            val label = when (c.daysLeft) {
                0 -> "今天截止"
                1 -> "明天截止"
                else -> "剩 ${c.daysLeft} 天"
            }
            "【$label】${c.notice.title}"
        }
        val firstUrl = notificationOriginalUrl(shown.first().notice.url)
        val intent = firstUrl?.let { Intent(Intent.ACTION_VIEW, Uri.parse(it)) } ?: Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pending = PendingIntent.getActivity(
            ctx, DEADLINE_NOTIFY_ID, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val built = NotificationCompat.Builder(ctx, DEADLINE_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notice)
            .setContentTitle("校园通知雷达 · 截止日提醒")
            .setContentText(lines.first())
            .setStyle(NotificationCompat.BigTextStyle().bigText(lines.joinToString("\n")))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        if (runCatching { NotificationManagerCompat.from(ctx).notify(DEADLINE_NOTIFY_ID, built) }.isSuccess) {
            store.markDeadlinesReminded(candidates.map { it.key })
        }
    }

    fun postTest(ctx: Context): Boolean = sendNotice(
        ctx, TEST_NOTIFY_ID, "校园通知雷达 · 测试通知",
        "这是一条测试消息，用于检查手机是否能显示提醒。",
    )

    private fun sendNotice(
        ctx: Context, id: Int, title: String, body: String, detail: String? = null,
        original: String? = null, batchKey: String? = null,
    ): Boolean {
        ensureChannel(ctx)
        if (!canPost(ctx)) return false
        val openOriginal = original?.let { Intent(Intent.ACTION_VIEW, Uri.parse(it)) }
        val intent = openOriginal ?: Intent(ctx, MainActivity::class.java).apply {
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
            .addExtras(Bundle().apply { batchKey?.let { putString(EXTRA_BATCH, it) } })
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

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val store = Store(applicationContext)
        event("BACKGROUND_WORK_STARTED", "attempt=$runAttemptCount")
        try {
            val result = deliveryLock.withLock { checkNotices(store) }
            if (result == Result.success()) {
                runCatching { NoticeNotify.checkAppUpdate(applicationContext, store) }
                    .onFailure { if (it is CancellationException) throw it }
            }
            event("BACKGROUND_WORK_FINISHED", "result=$result")
            result
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            event("BACKGROUND_WORK_FAILED", "type=${error.javaClass.simpleName}")
            retryOrWait(store, "公告检查异常")
        }
    }

    private fun report(store: Store, message: String) =
        store.completeReminderCheck(message, inputData.getBoolean(NoticeNotify.MANUAL_CHECK, false))

    private fun retryOrWait(store: Store, reason: String): Result {
        val retry = shouldRetryNoticeFetch(runAttemptCount)
        if (retry) event("BACKGROUND_WORK_RETRY", "attempt=$runAttemptCount")
        report(store, reason + if (retry) "，稍后重试" else "，等待下次定时检查")
        return if (retry) Result.retry() else Result.success()
    }

    private fun event(name: String, detail: String = "") {
        Log.i(NoticeNotify.LOG_TAG, "$name work=$id $detail")
    }

    private fun checkNotices(store: Store): Result {
        val subscription = store.notificationSubscription()
        if (subscription.school.isNotEmpty() && (subscription.file.isEmpty() || subscription.units.isEmpty())) {
            report(store, "尚未订阅栏目")
            return Result.success()
        }
        val fetched = if (subscription.school.isEmpty()) store.refresh(preferLatest = true)
        else store.refreshSchool(subscription.file, onlineOnly = true, requiredUnits = subscription.units)
        if (fetched == null) event("ANNOUNCEMENT_FETCH_FAILED")
        else event("ANNOUNCEMENT_FETCH_SUCCESS", "items=${fetched.first.items.size}")

        val primaryScoped = fetched?.first?.items.orEmpty().filter {
            subscription.school.isEmpty() ||
                ((it.school.isEmpty() || it.school == subscription.school) && unitOf(it) in subscription.units)
        }
        // 多校关注后台轮询：同时拉取已关注高校的新公告（与主校去重合并）
        val followed = store.followedSchools().filter { it.id != subscription.school }
        val followedItems = followed.flatMap { f ->
            val snap = runCatching { store.refreshSchool(f.file, onlineOnly = true)?.first }.getOrNull()
            snap?.items.orEmpty().map { n -> if (n.school.isBlank()) n.copy(school = f.id) else n }
        }
        val scopedItems = if (followedItems.isEmpty()) primaryScoped else {
            (primaryScoped + followedItems).distinctBy { it.id }
        }
        val mute = store.muteKeywords
        val watch = store.watchKeywords
        val candidates = scopedItems
            .filter { mute.isEmpty() || !matchesAnyKeyword(it, mute) }
            .mapNotNull { item ->
                QueuedAnnouncement.from(item)?.let { it.copy(school = it.school.ifEmpty { subscription.school }) }
            }
        val schools = if (NoticeNotify.canPost(applicationContext)) {
            buildMap {
                for (s in store.bundledSchoolIndex()) put(s.id, s.name)
                // 优先用关注列表里记录的中文校名，避免新接入学校尚未进内置目录时显示 10 位编码
                for (f in followed) if (f.name.isNotBlank()) put(f.id, f.name)
            }
        } else emptyMap()
        val result = store.withNotificationSubscription(subscription) {
            val previous = store.readNotificationQueue()
            val queue = previous.collect(
                subscription.key, subscription.since, System.currentTimeMillis(), store.readIds(), candidates,
            )
            if (queue != previous) check(store.saveNotificationQueue(queue))
            val alreadyPending = previous.pending.map { it.id }.toSet()
            val discovered = queue.pending.filterNot { it.id in alreadyPending }
            if (discovered.isNotEmpty()) event("NEW_ANNOUNCEMENT_DETECTED", "ids=${discovered.traceIds()}")
            val alreadySubmitted = previous.submitted.toHashSet()
            val repeated = candidates.count { it.id in alreadySubmitted }
            if (repeated > 0) event("ANNOUNCEMENT_NOTIFICATION_DUPLICATED", "suppressed=$repeated")
            if (queue.pending.isNotEmpty()) event("ANNOUNCEMENT_PENDING_NOTIFICATION", "count=${queue.pending.size}")

            val batch = queue.batch()
            when {
                batch.isEmpty() -> "没有需要提醒的新公告"
                !NoticeNotify.canPost(applicationContext) -> "系统通知不可用，待发 ${queue.pending.size} 条"
                NoticeNotify.post(applicationContext, batch, schools, watch) -> {
                    check(store.saveNotificationQueue(queue.submitted(batch)))
                    event("NOTIFICATION_POST_SUCCESS", "ids=${batch.traceIds()}")
                    "已向系统提交 ${batch.size} 条公告"
                }
                else -> {
                    event("NOTIFICATION_POST_FAILED", "ids=${batch.traceIds()}")
                    "系统未接受通知，保留待发"
                }
            }
        } ?: return Result.success()
        NoticeNotify.checkDeadlines(applicationContext, store, scopedItems)
        DeadlineWidgetProvider.refreshAll(applicationContext)
        if (fetched == null) return retryOrWait(store, "在线快照不可用。$result")
        report(store, "$result（${fetched.second}）")
        return Result.success()
    }
}
