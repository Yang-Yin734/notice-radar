package io.github.yangyin734.noticeradar

/** 学校与栏目共同决定提醒订阅范围；集合顺序变化不该重置基线。 */
internal fun notificationScope(schoolId: String, schoolFile: String, units: Set<String>): String =
    listOf(schoolId, schoolFile, units.sorted().joinToString("\u001f")).joinToString("\u001e")

/** firstSeenAt 与 notifySince 均由服务端/本地写成 UTC ISO 时间。 */
internal fun isFreshSince(firstSeenAt: String, since: String): Boolean =
    firstSeenAt.isNotEmpty() && since.isNotEmpty() && firstSeenAt > since
