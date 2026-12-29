package io.github.yangyin734.noticeradar

import org.junit.Assert.assertEquals
import org.junit.Test

class WidgetDataTest {
    private fun item(id: String, date: String, deadline: String? = null, title: String = "通知 $id") = Notice(
        id = id,
        title = title,
        url = "https://example.edu.cn/$id",
        date = date,
        tag = null,
        sourceId = "jwc",
        sourceName = "教务处·公告",
        firstSeenAt = "${date}T00:00:00.000Z",
        unit = "教务处",
        deadline = deadline,
        school = "uestc",
    )

    @Test
    fun prioritizesUrgentDeadlinesAndBackfillsLatestExcludingMuted() {
        val items = listOf(
            item("n1", "2026-12-07", deadline = null, title = "采购招标公告"),
            item("n2", "2026-12-07", deadline = "2026-12-10", title = "四六级报名"),
            item("n3", "2026-12-06", deadline = null, title = "普通放假通知"),
            item("n4", "2026-12-05", deadline = "2026-12-07", title = "退课最后一天"),
            item("n5", "2026-12-04", deadline = null, title = "较早通知"),
        )
        val rows = selectWidgetNotices(
            items = items,
            schoolId = "uestc",
            units = setOf("教务处"),
            muteKeywords = listOf("招标"),
            todayYmd = "2026-12-07",
            maxCount = 3,
        )
        assertEquals(listOf("n4", "n2", "n3"), rows.map { it.notice.id })
        assertEquals(listOf("今天截止", "剩 3天", "12-06"), rows.map { it.badge })
    }

    @Test
    fun includesFollowedSchoolsAndRespectsMuteKeywords() {
        val primary = item("p1", "2026-12-06", deadline = null, title = "主校通知")
        val followedUrgent = item("f1", "2026-12-07", deadline = "2026-12-08", title = "关注校四六级报名")
            .copy(school = "4133011646", unit = "教务处")
        val followedMuted = item("f2", "2026-12-07", deadline = "2026-12-07", title = "关注校设备采购招标")
            .copy(school = "4133011646", unit = "教务处")
        val unfollowed = item("u1", "2026-12-07", deadline = "2026-12-07", title = "未关注校通知")
            .copy(school = "zzu", unit = "教务处")

        val rows = selectWidgetNotices(
            items = listOf(primary, followedUrgent, followedMuted, unfollowed),
            schoolId = "uestc",
            units = setOf("教务处"),
            muteKeywords = listOf("招标"),
            todayYmd = "2026-12-07",
            maxCount = 3,
            followedSchoolIds = setOf("4133011646"),
        )
        assertEquals(listOf("f1", "p1"), rows.map { it.notice.id })
        assertEquals(listOf("明天截止", "12-06"), rows.map { it.badge })
    }
}
