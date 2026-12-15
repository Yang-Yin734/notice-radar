package io.github.yangyin734.noticeradar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 安卓端未来日期防线测试，与网页版同一口径：
 * date 晚于北京时间今天归「日期待核」排最后，行内不直写未来日期；
 * 「新抓到」是 24 小时内抓到，不是刚发布。
 * 回归样本：2026-12-15 抓到的三峡大学条目标成 12-16 顶到列表最前。
 */
class DateDefenseTest {

    private fun notice(id: String, date: String, firstSeenAt: String = "2026-12-15T05:07:15.237Z") =
        Notice(
            id = id,
            title = "t$id",
            url = "https://example.edu/$id",
            date = date,
            tag = null,
            sourceId = "s",
            sourceName = "源",
            firstSeenAt = firstSeenAt,
        )

    @Test
    fun `明天归待核，今天和过去正常，空归未知`() {
        val today = "2026-12-15"
        assertEquals(DateBucket.SUSPECT, dateBucket("2026-12-16", today))
        assertEquals(DateBucket.NORMAL, dateBucket("2026-12-15", today))
        assertEquals(DateBucket.NORMAL, dateBucket("2025-12-16", today))
        assertEquals(DateBucket.UNKNOWN, dateBucket("", today))
        assertEquals("日期待核", dateGroupKey("2026-12-16", today))
        assertEquals("发布日期未知", dateGroupKey("", today))
        assertEquals("2026-12-15", dateGroupKey("2026-12-15", today))
    }

    @Test
    fun `跨年：12月31日看1月1日是待核，1月1日当天正常`() {
        assertEquals(DateBucket.SUSPECT, dateBucket("2027-01-01", "2026-12-31"))
        assertEquals(DateBucket.NORMAL, dateBucket("2027-01-01", "2027-01-01"))
        assertEquals(DateBucket.NORMAL, dateBucket("2026-12-31", "2027-01-01"))
    }

    @Test
    fun `排序：未来日期不顶最前，待核排在未知之后`() {
        val items = listOf(
            notice("future", "2026-12-16"),
            notice("unknown", ""),
            notice("today", "2026-12-15"),
            notice("yesterday", "2026-12-14"),
        )
        val sorted = sortNoticesByDate(items, "2026-12-15").map { it.id }
        assertEquals(listOf("today", "yesterday", "unknown", "future"), sorted)
    }

    @Test
    fun `行内文案：发布与抓到分开，未来日期不直写`() {
        val today = "2026-12-15"
        // firstSeenAt 2026-12-15T05:07Z = 北京时间 12-15 13:07
        assertEquals(
            "发布 12月15日 · 12月15日抓到",
            noticeDateLine("2026-12-15", "2026-12-15T05:07:15.237Z", today),
        )
        assertEquals(
            "日期待核 · 12月15日抓到",
            noticeDateLine("2026-12-16", "2026-12-15T05:07:15.237Z", today),
        )
        assertEquals(
            "发布日期未知 · 12月15日抓到",
            noticeDateLine("", "2026-12-15T05:07:15.237Z", today),
        )
    }

    @Test
    fun `新抓到只认24小时内`() {
        val now = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US).apply {
            timeZone = java.util.TimeZone.getTimeZone("UTC")
        }.parse("2026-12-15T14:00:00Z")!!.time
        assertTrue(isNewlyFetched("2026-12-15T05:07:15.237Z", now))
        assertFalse(isNewlyFetched("2026-12-13T05:07:15.237Z", now))
        assertFalse(isNewlyFetched("", now))
    }

    @Test
    fun `北京时间今天不被UTC日期带偏`() {
        // 2026-12-15T16:30Z = 北京时间 12-16 00:30
        val ms = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US).apply {
            timeZone = java.util.TimeZone.getTimeZone("UTC")
        }.parse("2026-12-15T16:30:00Z")!!.time
        assertEquals("2026-12-16", beijingToday(ms))
        assertEquals("2026-12-16", fetchedDay("2026-12-15T16:30:00Z"))
    }
}
