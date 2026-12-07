package io.github.yangyin734.noticeradar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ProfileBackupTest {
    @Test
    fun exportAndImportRoundTrip() {
        val raw = exportProfileJson(
            schoolId = "uestc",
            schoolFile = "uestc.json",
            units = setOf("教务处", "研究生院"),
            watchKeywords = listOf("推免", "四六级"),
            muteKeywords = listOf("招标"),
            fav = setOf("id-1", "id-2"),
            themeOverride = true,
        )
        val parsed = importProfileJson(raw).getOrThrow()
        assertEquals("uestc", parsed.schoolId)
        assertEquals("uestc.json", parsed.schoolFile)
        assertEquals(setOf("教务处", "研究生院"), parsed.units)
        assertEquals(listOf("推免", "四六级"), parsed.watchKeywords)
        assertEquals(listOf("招标"), parsed.muteKeywords)
        assertEquals(setOf("id-1", "id-2"), parsed.fav)
        assertEquals(true, parsed.themeOverride)
    }

    @Test
    fun importRejectsInvalidOrForeignJson() {
        assertTrue(importProfileJson("{not-json}").isFailure)
        assertTrue(importProfileJson("""{"app":"other","schoolId":"uestc"}""").isFailure)
        val minimal = importProfileJson("""{"app":"notice-radar","schoolId":"zzu"}""").getOrThrow()
        assertEquals("zzu", minimal.schoolId)
        assertEquals("zzu.json", minimal.schoolFile)
        assertNull(minimal.themeOverride)
    }
}
