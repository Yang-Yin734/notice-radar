package io.github.yangyin734.noticeradar

import java.net.URI
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/** 学校与栏目共同决定提醒订阅范围；集合顺序变化不该重置基线。 */
internal fun notificationScope(schoolId: String, schoolFile: String, units: Set<String>): String =
    listOf(schoolId, schoolFile, units.sorted().joinToString("\u001f")).joinToString("\u001e")

/** firstSeenAt 与 notifySince 均由服务端/本地写成 UTC ISO 时间。 */
internal fun isFreshSince(firstSeenAt: String, since: String): Boolean =
    notificationTime(firstSeenAt)?.let { first -> notificationTime(since)?.let { first > it } } == true

private val utcTime = Regex("""(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z""")

internal fun notificationTime(value: String): Long? {
    val parts = utcTime.matchEntire(value) ?: return null
    val millis = parts.groupValues[2].padEnd(3, '0').take(3)
    return runCatching {
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
            isLenient = false
        }.parse("${parts.groupValues[1]}.${millis}Z")?.time
    }.getOrNull()
}

internal fun shouldRequestNotificationPermission(sdk: Int, granted: Boolean, requested: Boolean): Boolean =
    sdk >= 33 && !granted && !requested

internal fun shouldRetryNoticeFetch(attempt: Int): Boolean = attempt < 2

internal fun notificationOriginalUrl(value: String): String? = runCatching {
    URI(value).takeIf { it.scheme.equals("https", true) && !it.host.isNullOrBlank() && it.rawUserInfo == null }
        ?.toASCIIString()
}.getOrNull()

internal fun pilotCoversNotificationUnits(subscribed: Set<String>, pilotUnits: Collection<String>): Boolean =
    subscribed.isNotEmpty() && pilotUnits.containsAll(subscribed)
