package io.github.yangyin734.noticeradar

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * 未勾选学院不进主页的回归测试（2026-12-16 用户质问"之前不是修过吗"）。
 *
 * 上次只修了网页版栏目 chips；这次的根因是学院名各校重名（教务处到处都是），
 * 只按学院名过滤时，全校汇总数据一混进来，别校同名学院的通知就冒充已勾选的显示，
 * 安卓栏目 tab 也没按勾选过滤。规则：学校 + 学院双对上才显示。
 */
class UnitFilterTest {

    private fun notice(id: String, school: String, sourceName: String, sourceId: String = id) =
        Notice(
            id = id,
            title = "t$id",
            url = "https://example.edu/$id",
            date = "2026-12-15",
            tag = null,
            sourceId = sourceId,
            sourceName = sourceName,
            firstSeenAt = "2026-12-15T05:07:15.237Z",
            school = school,
        )

    private val items = listOf(
        notice("a", "uestc", "数学科学学院·通知公告", "math"),
        notice("b", "uestc", "物理学院·通知公告", "physics"),
        // 别校同名学院：勾了电子科大数学学院，不该把中科大数学学院也放进来
        notice("c", "ustc", "数学科学学院·通知公告", "ustc-math"),
        notice("d", "uestc", "教务处·通知公告", "jwc"),
        notice("e", "nuaa", "教务处·通知公告", "nuaa-jwc"),
    )

    @Test
    fun `勾了A学院不勾B学院，主页只有A且别校同名学院不混入`() {
        val visible = filterNotices(
            items, "", null, false, emptySet(),
            schoolId = "uestc", units = setOf("数学科学学院", "教务处"),
        )
        assertEquals(listOf("a", "d"), visible.map { it.id })
    }

    @Test
    fun `取消勾选后立即消失，一个都不勾什么都不显示`() {
        val afterUncheck = filterNotices(
            items, "", null, false, emptySet(),
            schoolId = "uestc", units = setOf("教务处"),
        )
        assertEquals(listOf("d"), afterUncheck.map { it.id })
        val none = filterNotices(
            items, "", null, false, emptySet(),
            schoolId = "uestc", units = emptySet(),
        )
        assertEquals(emptyList<String>(), none.map { it.id })
    }

    @Test
    fun `没主动选过学校照旧全部显示，老用户不受影响`() {
        val visible = filterNotices(
            items, "", null, false, emptySet(),
            schoolId = "", units = emptySet(),
        )
        assertEquals(items.map { it.id }, visible.map { it.id })
    }

    @Test
    fun `栏目tab只显示已勾选学院的来源`() {
        val sources = listOf(
            SourceStat("math", "数学科学学院·通知公告", 1),
            SourceStat("physics", "物理学院·通知公告", 1),
            SourceStat("ustc-math", "数学科学学院·通知公告", 1),
            SourceStat("jwc", "教务处·通知公告", 1),
            SourceStat("nuaa-jwc", "教务处·通知公告", 1),
        )
        val tabs = visibleSources(sources, items, "uestc", setOf("数学科学学院", "教务处"))
        assertEquals(listOf("math", "jwc"), tabs.map { it.sourceId })
        // 没选学校时全部来源照旧
        assertEquals(sources, visibleSources(sources, items, "", emptySet()))
    }

    @Test
    fun `统计范围与主页一致`() {
        val scoped = scopedNotices(items, "uestc", setOf("数学科学学院"))
        assertEquals(listOf("a"), scoped.map { it.id })
        assertEquals(items, scopedNotices(items, "", emptySet()))
    }
}
