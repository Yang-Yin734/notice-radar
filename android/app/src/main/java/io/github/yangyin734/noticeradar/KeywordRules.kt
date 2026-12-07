package io.github.yangyin734.noticeradar

/** 解析逗号/分号/顿号/换行分隔的关键词，去空并按小写去重保序。 */
fun parseKeywords(raw: String): List<String> {
    if (raw.isBlank()) return emptyList()
    val seen = LinkedHashSet<String>()
    val result = mutableListOf<String>()
    for (part in raw.split(',', '，', ';', '；', '、', '\n', '\r')) {
        val trimmed = part.trim()
        if (trimmed.isEmpty()) continue
        if (seen.add(trimmed.lowercase())) {
            result += trimmed
        }
    }
    return result
}

fun formatKeywords(keywords: Collection<String>): String = keywords.joinToString("，")

/** 判断通知标题/标签/来源是否命中任一关键词（大小写不敏感）。 */
fun matchesAnyKeyword(notice: Notice, keywords: Collection<String>): Boolean {
    if (keywords.isEmpty()) return false
    val haystack = (notice.title + " " + (notice.tag ?: "") + " " + notice.sourceName).lowercase()
    return keywords.any { kw ->
        val needle = kw.trim().lowercase()
        needle.isNotEmpty() && haystack.contains(needle)
    }
}
