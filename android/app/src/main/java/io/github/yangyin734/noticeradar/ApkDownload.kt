package io.github.yangyin734.noticeradar

import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Cache partial bytes under the digest of the release they belong to. */
internal object ApkDownload {
    private const val MAX_BYTES = 64L * 1024 * 1024
    private val digestPattern = Regex("[0-9a-fA-F]{64}")
    private val rangePattern = Regex("bytes ([0-9]+)-([0-9]+)/([0-9]+)")
    private val hex = "0123456789abcdef"

    fun isDigest(value: String): Boolean = digestPattern.matches(value)

    @Synchronized
    fun fetch(url: URL, target: File, expectedSha256: String, progress: (Int) -> Unit): File {
        require(isDigest(expectedSha256)) { "更新清单缺少有效的 SHA-256" }
        val sha = expectedSha256.lowercase()
        if (matches(target, sha)) return target.also { progress(100) }
        if (target.exists() && !target.delete()) throw IOException("无法清理旧安装包")

        val part = File(target.parentFile, "${target.name}.$sha.part")
        target.parentFile?.listFiles()?.filter {
            it.name.startsWith("${target.name}.") && it.name.endsWith(".part") && it != part
        }?.forEach { it.delete() }
        if (!matches(part, sha)) {
            if (part.length() >= MAX_BYTES) discard(part)
            val offset = part.length()
            if (!transfer(url, part, offset, progress)) {
                discard(part)
                transfer(url, part, 0, progress)
            }
            if (!matches(part, sha)) {
                discard(part)
                throw IOException("安装包 SHA-256 校验失败，请重试")
            }
        }
        if (!part.renameTo(target)) throw IOException("无法保存已校验的安装包")
        progress(100)
        return target
    }

    /** Returns false only if the server can no longer satisfy a saved offset. */
    private fun transfer(url: URL, part: File, offset: Long, progress: (Int) -> Unit): Boolean {
        val conn = (url.openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 60_000
            instanceFollowRedirects = false
            useCaches = false
            setRequestProperty("User-Agent", "notice-radar-app")
            setRequestProperty("Accept-Encoding", "identity")
            if (offset > 0) setRequestProperty("Range", "bytes=$offset-")
        }
        try {
            val code = conn.responseCode
            if (code == 416 && offset > 0) return false
            val length = conn.getHeaderField("Content-Length")?.trim()?.toLongOrNull()
            val encoding = conn.getHeaderField("Content-Encoding")
            if (encoding != null && !encoding.equals("identity", ignoreCase = true)) {
                throw IOException("下载服务器返回了不支持的编码")
            }
            val append = code == 206 && offset > 0
            val total = when {
                append -> {
                    val match = rangePattern.matchEntire(conn.getHeaderField("Content-Range").orEmpty())
                    val start = match?.groupValues?.get(1)?.toLongOrNull()
                    val end = match?.groupValues?.get(2)?.toLongOrNull()
                    val size = match?.groupValues?.get(3)?.toLongOrNull()
                    if (start != offset || end == null || size == null || end != size - 1 ||
                        size <= offset || size > MAX_BYTES || (length != null && length != size - offset)) {
                        return false
                    }
                    size
                }
                code == 200 -> length ?: -1L
                else -> throw IOException("下载失败：HTTP $code")
            }
            if (total > MAX_BYTES || total == 0L) throw IOException("安装包大小异常")
            var written = if (append) offset else 0L
            conn.inputStream.use { input ->
                java.io.FileOutputStream(part, append).use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val count = input.read(buffer)
                        if (count == -1) break
                        written += count
                        if (written > MAX_BYTES || (total > 0 && written > total)) {
                            throw IOException("安装包长度超出响应声明")
                        }
                        output.write(buffer, 0, count)
                        progress(progressPercent(total, written).coerceAtMost(99))
                    }
                }
            }
            if (total > 0 && written != total) throw IOException("下载中断，重试将继续下载")
            return true
        } finally {
            conn.disconnect()
        }
    }

    private fun discard(file: File) {
        if (file.exists() && !file.delete()) throw IOException("无法清理未完成的下载")
    }

    private fun matches(file: File, sha: String): Boolean {
        if (!file.isFile || file.length() !in 1..MAX_BYTES) return false
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val count = input.read(buffer)
                if (count == -1) break
                digest.update(buffer, 0, count)
            }
        }
        return buildString(64) {
            for (byte in digest.digest()) {
                val n = byte.toInt() and 255
                append(hex[n ushr 4])
                append(hex[n and 15])
            }
        } == sha
    }
}
