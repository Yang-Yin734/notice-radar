package io.github.yangyin734.noticeradar

import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.assertEquals
import org.junit.Test

class NotificationRulesTest {
    @Test fun firstBackgroundRunKeepsNewItemsSinceEnableTime() {
        val enabledAt = "2026-11-01T08:00:00.000Z"
        assertFalse(isFreshSince("2026-11-01T07:59:59.999Z", enabledAt))
        assertFalse(isFreshSince(enabledAt, enabledAt))
        assertTrue(isFreshSince("2026-11-01T08:12:00.000Z", enabledAt))
        assertFalse(isFreshSince("", enabledAt))
    }

    @Test fun changingSchoolOrUnitsResetsScopeButUnitOrderDoesNot() {
        val a = notificationScope("uestc", "uestc.json", setOf("教务处", "研究生院"))
        assertEquals(a, notificationScope("uestc", "uestc.json", linkedSetOf("研究生院", "教务处")))
        assertNotEquals(a, notificationScope("zzu", "zzu.json", setOf("教务处", "研究生院")))
        assertNotEquals(a, notificationScope("uestc", "uestc.json", setOf("教务处")))
    }
}
