package io.github.yangyin734.noticeradar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class KeywordRulesTest {
    private val sample = Notice(
        id = "1",
        title = "关于 2026 年推免研究生与 CET-4 四六级报名的通知",
        url = "https://example.edu.cn/1",
        date = "2026-12-07",
        tag = "教管",
        sourceId = "jwc",
        sourceName = "教务处·学生事务",
        firstSeenAt = "2026-12-07T00:00:00.000Z",
    )

    @Test
    fun parseKeywordsSplitsAndDeduplicatesCaseInsensitively() {
        val parsed = parseKeywords(" 推免，四六级; cet-4, 推免、\n奖学金 ")
        assertEquals(listOf("推免", "四六级", "cet-4", "奖学金"), parsed)
        assertEquals("推免，四六级，cet-4，奖学金", formatKeywords(parsed))
    }

    @Test
    fun matchesAnyKeywordMatchesTitleTagAndSource() {
        assertTrue(matchesAnyKeyword(sample, listOf("CET-4")))
        assertTrue(matchesAnyKeyword(sample, listOf("教管")))
        assertTrue(matchesAnyKeyword(sample, listOf("学生事务")))
        assertFalse(matchesAnyKeyword(sample, listOf("招标")))
        assertFalse(matchesAnyKeyword(sample, emptyList()))
    }
}
