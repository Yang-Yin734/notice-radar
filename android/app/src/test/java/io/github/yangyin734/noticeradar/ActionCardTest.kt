package io.github.yangyin734.noticeradar

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class ActionCardTest {

    @Test
    fun ignoresPlainNewsAndExtractsActionCard() {
        val news = Notice(
            id = "1",
            title = "我校参加全省教学改革交流会",
            url = "https://example.edu.cn/1",
            date = "2026-12-20",
            tag = "新闻",
            sourceId = "news",
            sourceName = "新闻网",
            firstSeenAt = "2026-12-20T08:00:00Z",
        )
        assertNull(extractActionCard(news))

        val exam = Notice(
            id = "2",
            title = "关于开展本科生四六级报名的通知",
            url = "https://example.edu.cn/2",
            date = "2026-12-20",
            tag = "考试",
            sourceId = "jwc",
            sourceName = "教务处",
            firstSeenAt = "2026-12-20T08:00:00Z",
            deadline = "2026-12-30",
            attachments = listOf(NoticeAttachment("报名表.docx", "https://example.edu.cn/a.docx")),
            actionUrl = "https://xk.example.edu.cn",
        )
        val card = extractActionCard(exam)
        assertNotNull(card)
        assertEquals("考试与考核", card!!.actionType)
        assertEquals("本科生", card.audience)
        assertEquals("2026-12-30", card.deadline)
    }
}
