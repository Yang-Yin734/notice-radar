package io.github.yangyin734.noticeradar

import org.json.JSONArray
import org.json.JSONObject

internal data class QueuedAnnouncement(
    val id: String,
    val title: String,
    val url: String,
    val school: String,
    val seenAt: Long,
) {
    companion object {
        fun from(notice: Notice): QueuedAnnouncement? {
            val seenAt = notificationTime(notice.firstSeenAt) ?: return null
            if (notice.id.isBlank() || notice.title.isBlank()) return null
            return QueuedAnnouncement(notice.id, notice.title, notice.url, notice.school, seenAt)
        }
    }
}

internal const val NOTICE_CATCH_UP_MS = 24 * 60 * 60 * 1000L
private const val MAX_PENDING = 24
private const val MAX_SUBMITTED = 3000
private const val MAX_BATCH = 3

internal data class NotificationQueue(
    val scope: String,
    val pending: List<QueuedAnnouncement> = emptyList(),
    val submitted: List<String> = emptyList(),
) {
    fun collect(
        subscription: String,
        since: Long,
        now: Long,
        read: Set<String>,
        fetched: List<QueuedAnnouncement>,
    ): NotificationQueue {
        val existing = if (scope == subscription) pending else emptyList()
        val seen = submitted.toHashSet()
        val cutoff = maxOf(since, now - NOTICE_CATCH_UP_MS)
        val eligible = (existing + fetched).asSequence()
            .filter { it.id !in read && it.id !in seen && it.seenAt > cutoff }
            .distinctBy { it.id }
            .sortedWith(compareByDescending<QueuedAnnouncement> { it.seenAt }.thenBy { it.id })
            .take(MAX_PENDING)
            .toList()
        return copy(scope = subscription, pending = eligible)
    }

    fun batch(): List<QueuedAnnouncement> = pending.take(MAX_BATCH)

    fun submitted(batch: List<QueuedAnnouncement>): NotificationQueue {
        val ids = batch.map { it.id }.toSet()
        return copy(
            pending = pending.filterNot { it.id in ids },
            submitted = (submitted + ids).distinct().takeLast(MAX_SUBMITTED),
        )
    }

    fun encode(): String = JSONObject()
        .put("scope", scope)
        .put("submitted", JSONArray(submitted))
        .put("pending", JSONArray(pending.map { item ->
            JSONObject().put("id", item.id).put("title", item.title).put("url", item.url)
                .put("school", item.school).put("seenAt", item.seenAt)
        })).toString()

    companion object {
        fun decode(encoded: String?, legacySubmitted: Set<String>): NotificationQueue {
            if (encoded.isNullOrBlank()) return NotificationQueue("", submitted = legacySubmitted.toList().takeLast(MAX_SUBMITTED))
            val json = JSONObject(encoded)
            val pending = json.getJSONArray("pending")
            val submitted = json.getJSONArray("submitted")
            return NotificationQueue(
                json.getString("scope"),
                List(pending.length()) { index ->
                    val item = pending.getJSONObject(index)
                    QueuedAnnouncement(
                        item.getString("id"), item.getString("title"), item.getString("url"),
                        item.getString("school"), item.getLong("seenAt"),
                    )
                },
                List(submitted.length()) { submitted.getString(it) },
            )
        }
    }
}

internal data class NotificationSubscription(
    val school: String,
    val file: String,
    val units: Set<String>,
    val since: Long,
) {
    val key: String get() = notificationScope(school, file, units)
}
