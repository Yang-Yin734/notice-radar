package io.github.yangyin734.noticeradar

data class WidgetRow(
    val notice: Notice,
    val badge: String,
)

/**
 * 为桌面小组件挑选最多 [maxCount] 条最值得关注的通知：
 * 优先展示 0~14 天内临近截止的条目（按剩余天数升序），不足时再用最新通知补齐。
 */
fun selectWidgetNotices(
    items: List<Notice>,
    schoolId: String,
    units: Set<String>,
    muteKeywords: Collection<String>,
    todayYmd: String,
    maxCount: Int = 3,
): List<WidgetRow> {
    if (maxCount <= 0) return emptyList()
    val visible = filterNotices(
        items = items,
        query = "",
        sourceFilter = null,
        favOnly = false,
        fav = emptySet(),
        schoolId = schoolId,
        units = units,
        muteKeywords = muteKeywords,
    )
    if (visible.isEmpty()) return emptyList()

    val urgent = visible.mapNotNull { n ->
        val days = diffDaysYmd(n.deadline, todayYmd) ?: return@mapNotNull null
        if (days in 0..14) n to days else null
    }.sortedBy { it.second }

    val picked = mutableListOf<WidgetRow>()
    val usedIds = HashSet<String>()
    for ((n, days) in urgent) {
        if (picked.size >= maxCount) break
        val badge = when (days) {
            0 -> "今天截止"
            1 -> "明天截止"
            else -> "剩 ${days}天"
        }
        picked += WidgetRow(n, badge)
        usedIds += n.id
    }

    for (n in visible) {
        if (picked.size >= maxCount) break
        if (!usedIds.add(n.id)) continue
        val badge = if (n.date.length >= 10) n.date.substring(5, 10) else n.date
        picked += WidgetRow(n, badge)
    }
    return picked
}
