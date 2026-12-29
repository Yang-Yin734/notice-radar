package io.github.yangyin734.noticeradar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class FollowAndOfflineFavTest {

    private fun notice(id: String, school: String, title: String = "通知 $id") = Notice(
        id = id,
        title = title,
        url = "https://example.edu.cn/$school/$id",
        date = "2026-12-25",
        tag = null,
        sourceId = "jwc",
        sourceName = "教务处",
        firstSeenAt = "2026-12-25T08:00:00Z",
        school = school,
    )

    @Test
    fun mergeFollowedSnapshotsDeduplicatesPerSchool() {
        val s1 = Snapshot("2026-12-25T08:00:00Z", 2, listOf(notice("1", "uestc"), notice("2", "uestc")), listOf(SourceStat("jwc", "教务处", 2)))
        val s2 = Snapshot("2026-12-26T08:00:00Z", 2, listOf(notice("1", "zzu"), notice("1", "zzu")), listOf(SourceStat("jwc", "教务处", 2)))
        val merged = mergeFollowedSnapshots(listOf("uestc" to s1, "zzu" to s2))!!
        assertEquals("2026-12-26T08:00:00Z", merged.generatedAt)
        assertEquals(3, merged.items.size)
        assertEquals(4, merged.bySource.first().count)
    }

    @Test
    fun mergeFavoriteNoticesIncludesOfflineSnapshots() {
        val current = listOf(notice("1", "uestc", "当前校收藏"))
        val offline = listOf(notice("2", "zzu", "他校离线收藏"), notice("1", "uestc", "旧副本"))
        val merged = mergeFavoriteNotices(current, setOf("1", "2"), offline)
        assertEquals(2, merged.size)
        assertEquals("当前校收藏", merged.first { it.id == "1" }.title)
        assertEquals("他校离线收藏", merged.first { it.id == "2" }.title)
    }

    @Test
    fun searchSchoolsPrioritizesActiveWithDataOverEmptyActive() {
        val list = listOf(
            SchoolInfo("empty1", "410001", "甲大学", "四川", "成都", "本科", "", "", false, emptyList(), "active", "empty1.json", emptyList(), 0),
            SchoolInfo("full1", "410002", "乙大学", "四川", "成都", "本科", "", "", false, emptyList(), "active", "full1.json", emptyList(), 12),
            SchoolInfo("pend1", "410003", "丙大学", "四川", "成都", "本科", "", "", false, emptyList(), "pending", null, emptyList(), 0),
        )
        val sorted = searchSchools(list, "大学")
        assertEquals(listOf("full1", "empty1", "pend1"), sorted.map { it.id })
    }

    @Test
    fun profileBackupPreservesFollowedSchoolsAndNoticeCodecRoundTripsAttachments() {
        val json = exportProfileJson(
            schoolId = "uestc",
            schoolFile = "uestc.json",
            units = setOf("教务处"),
            watchKeywords = listOf("四六级"),
            muteKeywords = emptyList(),
            fav = setOf("1"),
            themeOverride = true,
            followedSchools = listOf(FollowedSchool("uestc", "电子科技大学", "uestc.json")),
        )
        val profile = importProfileJson(json).getOrThrow()
        assertEquals(1, profile.followedSchools.size)
        assertEquals("uestc", profile.followedSchools[0].id)

        val n = notice("9", "uestc").copy(
            attachments = listOf(NoticeAttachment("申请表.pdf", "https://example.edu.cn/a.pdf")),
            actionUrl = "https://xk.example.edu.cn",
        )
        val decoded = decodeNoticeListJson(encodeNoticeListJson(listOf(n)))
        assertEquals(1, decoded.size)
        assertTrue(decoded[0].attachments.size == 1)
        assertEquals("https://xk.example.edu.cn", decoded[0].actionUrl)
    }
}
