package io.github.yangyin734.noticeradar

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * 安卓端未来日期防线，与网页版同一口径（2026-12-15 修复的显示层零容忍）：
 * 发布日期晚于北京时间今天的条目归「日期待核」，排在正常日期组之后，
 * 行内不直写那个未来日期。数据层已经纠正过，这里是防上游再漏一条时
 * 安卓旧逻辑把它顶到列表最前——防线不依赖数据永远干净。
 *
 * 全部纯函数，JVM 单测在 DateDefenseTest。
 */

/** 北京时间今天，YYYY-MM-DD。 */
fun beijingToday(nowMs: Long = System.currentTimeMillis()): String =
    SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
        timeZone = TimeZone.getTimeZone("Asia/Shanghai")
    }.format(Date(nowMs))

/** 条目按发布日期分三档：正常 / 无日期 / 日期待核（未来日期）。 */
enum class DateBucket { NORMAL, UNKNOWN, SUSPECT }

private val YMD = Regex("""^\d{4}-\d{2}-\d{2}$""")

fun dateBucket(date: String, today: String): DateBucket = when {
    date.isBlank() || !YMD.matches(date.take(10)) -> DateBucket.UNKNOWN
    date.take(10) > today -> DateBucket.SUSPECT
    else -> DateBucket.NORMAL
}

/** 分组头：正常条目用发布日期，无日期与待核各成一组（文案与网页版一致）。 */
fun dateGroupKey(date: String, today: String): String = when (dateBucket(date, today)) {
    DateBucket.NORMAL -> date.take(10)
    DateBucket.UNKNOWN -> "发布日期未知"
    DateBucket.SUSPECT -> "日期待核"
}

/**
 * 列表排序：正常日期组按发布日期从新到旧在前，
 * 其后「发布日期未知」，最后「日期待核」；同档内按抓到时间从新到旧。
 */
fun noticeDateComparator(today: String): Comparator<Notice> =
    compareBy<Notice> { dateBucket(it.date, today).ordinal }
        .thenByDescending { if (dateBucket(it.date, today) == DateBucket.NORMAL) it.date.take(10) else "" }
        .thenByDescending { it.firstSeenAt }

fun sortNoticesByDate(items: List<Notice>, today: String = beijingToday()): List<Notice> =
    items.sortedWith(noticeDateComparator(today))

/** 24 小时内抓到的标「新抓到」——是新抓到，不是刚发布，文案与网页版一致。 */
fun isNewlyFetched(firstSeenAt: String, nowMs: Long = System.currentTimeMillis()): Boolean {
    val seen = parseIsoMs(firstSeenAt) ?: return false
    return seen in (nowMs - 24 * 60 * 60 * 1000L)..nowMs
}

/** firstSeenAt 是 UTC ISO 串；转成北京自然日 YYYY-MM-DD，解析不了返回空串。 */
fun fetchedDay(firstSeenAt: String): String {
    val ms = parseIsoMs(firstSeenAt) ?: return ""
    return beijingToday(ms)
}

private fun parseIsoMs(iso: String): Long? {
    if (iso.isBlank()) return null
    // firstSeenAt 由抓取端生成，恒为 UTC 的 Z 形态；不用 XXX 是因为 minSdk 23 不支持
    val patterns = listOf(
        "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
        "yyyy-MM-dd'T'HH:mm:ss'Z'",
    )
    for (p in patterns) {
        try {
            val fmt = SimpleDateFormat(p, Locale.US)
            if (p.endsWith("'Z'")) fmt.timeZone = TimeZone.getTimeZone("UTC")
            fmt.isLenient = false
            return fmt.parse(iso)?.time
        } catch (e: Exception) {
            // 换下一种形态
        }
    }
    return null
}

private fun shortDay(ymd: String): String {
    val parts = ymd.split("-")
    if (parts.size != 3) return ymd
    val m = parts[1].toIntOrNull() ?: return ymd
    val d = parts[2].toIntOrNull() ?: return ymd
    return "${m}月${d}日"
}

/**
 * 行内日期文案：发布与抓到分开标，与网页版一致。
 * 未来日期不直写——只说「日期待核」，免得把明天当已发布。
 */
fun noticeDateLine(date: String, firstSeenAt: String, today: String): String {
    val fetched = fetchedDay(firstSeenAt)
    val fetchedPart = if (fetched.isNotEmpty()) " · ${shortDay(fetched)}抓到" else ""
    return when (dateBucket(date, today)) {
        DateBucket.NORMAL -> "发布 ${shortDay(date.take(10))}$fetchedPart"
        DateBucket.UNKNOWN -> "发布日期未知$fetchedPart"
        DateBucket.SUSPECT -> "日期待核$fetchedPart"
    }
}
