package io.github.yangyin734.noticeradar

/** 格式化为可直接粘贴进班级群/寝室群的极简播报纯文本。 */
fun formatGroupBroadcast(notice: Notice, schoolName: String): String {
    val head = listOf(schoolName.trim(), notice.sourceName.trim())
        .filter { it.isNotEmpty() }
        .joinToString(" · ")
    val lines = mutableListOf(
        if (head.isNotEmpty()) "【$head】${notice.title}" else notice.title,
    )
    notice.deadline?.takeIf { it.isNotBlank() }?.let { lines += "截止：$it" }
    if (notice.url.isNotBlank()) lines += "原文：${notice.url}"
    return lines.joinToString("\n")
}
