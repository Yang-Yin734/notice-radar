package io.github.yangyin734.noticeradar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotificationQueueTest {
    private val now = 1_790_000_000_000L
    private val since = now - 30_000L
    private val announcement = QueuedAnnouncement("id-a", "新公告", "https://example.edu.cn/a", "zzu", now - 5_000L)

    @Test fun permissionPromptOnlyOnFirstEligibleLaunch() {
        assertFalse(shouldRequestNotificationPermission(32, false, false))
        assertTrue(shouldRequestNotificationPermission(33, false, false))
        assertFalse(shouldRequestNotificationPermission(36, false, true))
        assertFalse(shouldRequestNotificationPermission(36, true, false))
    }

    @Test fun deniedDeliveryKeepsAnnouncementPendingAcrossRestart() {
        val queue = NotificationQueue("").collect("scope-a", since, now, emptySet(), listOf(announcement))
        assertEquals(listOf(announcement), queue.pending)
        assertTrue(queue.submitted.isEmpty())
        assertEquals(queue, NotificationQueue.decode(queue.encode(), emptySet()))
    }

    @Test fun grantDeliversPendingEvenWhenSameNoticeIsNotInNewSnapshot() {
        val before = NotificationQueue("scope-a", pending = listOf(announcement))
        val pending = before.collect("scope-a", since, now, emptySet(), emptyList())
        assertEquals(listOf(announcement), pending.batch())
        val after = pending.submitted(pending.batch())
        assertTrue(after.pending.isEmpty())
        assertEquals(listOf("id-a"), after.submitted)
    }

    @Test fun legacySubmittedIdsSurviveMigrationAndSuppressReplay() {
        val old = NotificationQueue.decode(null, setOf("id-a"))
        val replay = old.collect("scope-a", since, now, emptySet(), listOf(announcement))
        assertTrue(replay.pending.isEmpty())
        assertEquals(listOf("id-a"), replay.submitted)
    }

    @Test fun firstScopeDoesNotIncludeHistoryOrAlreadyReadAnnouncements() {
        val historical = announcement.copy(id = "history", seenAt = since)
        val queue = NotificationQueue("").collect("scope-a", since, now, setOf("id-a"), listOf(announcement, historical))
        assertTrue(queue.pending.isEmpty())
        assertTrue(queue.submitted.isEmpty())
    }

    @Test fun switchOfSubscriptionDiscardsOldPendingButRetainsSubmitted() {
        val old = NotificationQueue("scope-a", listOf(announcement), listOf("delivered"))
        val switched = old.collect("scope-b", since, now, emptySet(), emptyList())
        assertEquals("scope-b", switched.scope)
        assertTrue(switched.pending.isEmpty())
        assertEquals(listOf("delivered"), switched.submitted)
    }

    @Test fun scopeAndArchiveCapsLimitRegrantBacklog() {
        val recent = (1..32).map { announcement.copy(id = "id-$it", seenAt = now - it.toLong()) }
        val expired = announcement.copy(id = "expired", seenAt = now - NOTICE_CATCH_UP_MS)
        val collected = NotificationQueue("").collect("scope-a", 0, now, emptySet(), recent + expired)
        assertEquals(24, collected.pending.size)
        assertEquals(listOf("id-1", "id-2", "id-3"), collected.batch().map { it.id })
        assertEquals(21, collected.submitted(collected.batch()).pending.size)
    }

    @Test fun duplicateSnapshotsAndRestartDoNotRequeueSubmittedNotice() {
        val original = NotificationQueue("").collect("scope-a", since, now, emptySet(), List(3) { announcement })
        assertEquals(1, original.pending.size)
        val reopened = NotificationQueue.decode(original.submitted(original.batch()).encode(), emptySet())
        assertTrue(reopened.collect("scope-a", since, now, emptySet(), listOf(announcement)).pending.isEmpty())
    }

    @Test fun unusablePartialPilotRequiresRetryForUncoveredUnits() {
        assertTrue(pilotCoversNotificationUnits(setOf("MBA"), listOf("MBA")))
        assertFalse(pilotCoversNotificationUnits(setOf("MBA", "教务处"), listOf("MBA")))
        assertFalse(pilotCoversNotificationUnits(setOf("生态与环境学院"), listOf("计算机与人工智能学院")))
        assertTrue(shouldRetryNoticeFetch(1))
        assertFalse(shouldRetryNoticeFetch(2))
    }

    @Test fun isoDatesCompareAtEqualPrecisionAndInvalidDatesAreRejected() {
        assertFalse(isFreshSince("2026-11-21T00:00:00Z", "2026-11-21T00:00:00.000Z"))
        assertTrue(isFreshSince("2026-11-21T00:00:00.1Z", "2026-11-21T00:00:00.009Z"))
        assertNull(notificationTime("2026-02-31T00:00:00Z"))
    }

    @Test fun notificationOriginalAcceptsOnlyHttpsWithoutEmbeddedCredentials() {
        assertEquals("https://example.edu.cn/a", notificationOriginalUrl(announcement.url))
        assertNull(notificationOriginalUrl("http://example.edu.cn/a"))
        assertNull(notificationOriginalUrl("https://token@example.edu.cn/a"))
        assertNull(notificationOriginalUrl("intent://example.edu.cn/a"))
    }
}
