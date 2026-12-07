package io.github.yangyin734.noticeradar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DeadlineCalendarTest {
    private fun notice(id: String, deadline: String?) = Notice(
        id = id,
        title = "报名通知 $id",
        url = "https://example.edu.cn/$id",
        date = "2026-12-01",
        tag = "教管",
        sourceId = "jwc",
        sourceName = "教务处·重要公告",
        firstSeenAt = "2026-12-01T00:00:00.000Z",
        deadline = deadline,
    )

    @Test
    fun parseAndDiffDaysHandlesBoundaries() {
        assertNull(parseYmdUtcMidnight(null))
        assertNull(parseYmdUtcMidnight("2026-02-30"))
        assertEquals(0, diffDaysYmd("2026-12-07", "2026-12-07"))
        assertEquals(1, diffDaysYmd("2026-12-08", "2026-12-07"))
        assertEquals(3, diffDaysYmd("2026-12-10", "2026-12-07"))
        assertEquals(-1, diffDaysYmd("2026-12-06", "2026-12-07"))
    }

    @Test
    fun dueReminderCandidatesSelectsOnlyStageZeroOneThreeAndDedups() {
        val items = listOf(
            notice("past", "2026-12-06"),
            notice("d0", "2026-12-07"),
            notice("d1", "2026-12-08"),
            notice("d2", "2026-12-09"),
            notice("d3", "2026-12-10"),
            notice("d4", "2026-12-11"),
        )
        val out = dueReminderCandidates(items, "2026-12-07", setOf("d1:d1"))
        assertEquals(listOf("d0" to 0, "d3" to 3), out.map { it.notice.id to it.daysLeft })
        assertEquals(listOf("d0:d0", "d3:d3"), out.map { it.key })
    }
}
