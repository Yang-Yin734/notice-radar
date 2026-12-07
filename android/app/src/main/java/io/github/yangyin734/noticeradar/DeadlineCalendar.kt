package io.github.yangyin734.noticeradar

import android.content.Intent
import android.provider.CalendarContract
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

data class DueReminder(
    val notice: Notice,
    val daysLeft: Int,
    val key: String,
)

/** 解析 YYYY-MM-DD 为 UTC 当天 0 点毫秒（Android Calendar 全天事件规范要求 UTC 午夜）。 */
internal fun parseYmdUtcMidnight(ymd: String?): Long? {
    if (ymd.isNullOrBlank() || ymd.length < 10) return null
    val text = ymd.take(10)
    if (!Regex("""\d{4}-\d{2}-\d{2}""").matches(text)) return null
    return try {
        val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            isLenient = false
            timeZone = TimeZone.getTimeZone("UTC")
        }
        fmt.parse(text)?.time
    } catch (_: Exception) {
        null
    }
}

/** 取北京时间当前自然日 YYYY-MM-DD。 */
fun beijingTodayYmd(nowMs: Long = System.currentTimeMillis()): String {
    val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
        timeZone = TimeZone.getTimeZone("Asia/Shanghai")
    }
    return fmt.format(Date(nowMs))
}

/** 两个 YYYY-MM-DD 之间相差的天数（target - today）。 */
internal fun diffDaysYmd(targetYmd: String?, todayYmd: String): Int? {
    val target = parseYmdUtcMidnight(targetYmd) ?: return null
    val today = parseYmdUtcMidnight(todayYmd) ?: return null
    return Math.round((target - today).toDouble() / 86_400_000.0).toInt()
}

/**
 * 筛选需要做本地临期提醒的截止通知（仅今天、明天、3 天后三档），并按去重 key 排除已发记录。
 */
fun dueReminderCandidates(
    items: List<Notice>,
    todayYmd: String,
    alreadySent: Set<String>,
): List<DueReminder> {
    val stages = setOf(0, 1, 3)
    return items.mapNotNull { n ->
        val days = diffDaysYmd(n.deadline, todayYmd) ?: return@mapNotNull null
        if (days !in stages) return@mapNotNull null
        val key = "${n.id}:d$days"
        if (key in alreadySent) return@mapNotNull null
        DueReminder(notice = n, daysLeft = days, key = key)
    }.sortedWith(compareBy({ it.daysLeft }, { it.notice.date }))
}

/**
 * 构造系统日历插入 Intent：全天事件 + 截止日摘要 + 原文链接。
 */
fun buildCalendarIntent(notice: Notice): Intent? {
    val startUtc = parseYmdUtcMidnight(notice.deadline) ?: return null
    val endUtc = startUtc + 86_400_000L
    return Intent(Intent.ACTION_INSERT).apply {
        data = CalendarContract.Events.CONTENT_URI
        putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, true)
        putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, startUtc)
        putExtra(CalendarContract.EXTRA_EVENT_END_TIME, endUtc)
        putExtra(CalendarContract.Events.TITLE, "【截止】${notice.title}")
        putExtra(CalendarContract.Events.DESCRIPTION, "来源：${notice.sourceName}\n原文：${notice.url}")
    }
}
