package io.github.yangyin734.noticeradar

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 后台下载状态机的纯逻辑测试。
 *
 * 关键回归：同版本下载进行中时界面回来再点，不能重复启动一个下载
 * 把进度清零；不同版本则必须能启动新任务。
 */
class UpdateDownloadStateTest {

    @Test
    fun `同版本正在下载时不重复启动`() {
        assertFalse(
            UpdateDownloadState.shouldStart(
                UpdateDownloadState.Status.Running("0.19.3", 42), "0.19.3",
            ),
        )
    }

    @Test
    fun `空闲、完成、失败或换版本时可以启动`() {
        assertTrue(UpdateDownloadState.shouldStart(UpdateDownloadState.Status.Idle, "0.19.3"))
        assertTrue(
            UpdateDownloadState.shouldStart(
                UpdateDownloadState.Status.Done("0.19.2", "/tmp/a.apk"), "0.19.3",
            ),
        )
        assertTrue(
            UpdateDownloadState.shouldStart(
                UpdateDownloadState.Status.Failed("0.19.3", "网络中断"), "0.19.3",
            ),
        )
        assertTrue(
            UpdateDownloadState.shouldStart(
                UpdateDownloadState.Status.Running("0.19.2", 80), "0.19.3",
            ),
        )
    }
}
