package io.github.yangyin734.noticeradar

import org.junit.Assert.assertEquals
import org.junit.Test

class BroadcastFormatTest {
    @Test
    fun formatsCleanGroupBroadcastWithOptionalDeadline() {
        val withDeadline = Notice(
            id = "n1",
            title = "关于选课退补的通知",
            url = "https://example.edu.cn/1",
            date = "2026-12-26",
            tag = "教管",
            sourceId = "jwc",
            sourceName = "教务处·重要公告",
            firstSeenAt = "2026-12-26T00:00:00.000Z",
            deadline = "2026-12-30",
        )
        assertEquals(
            "【电子科技大学 · 教务处·重要公告】关于选课退补的通知\n截止：2026-12-30\n原文：https://example.edu.cn/1",
            formatGroupBroadcast(withDeadline, "电子科技大学"),
        )

        val noDeadline = withDeadline.copy(deadline = null)
        assertEquals(
            "【教务处·重要公告】关于选课退补的通知\n原文：https://example.edu.cn/1",
            formatGroupBroadcast(noDeadline, ""),
        )
    }
}
