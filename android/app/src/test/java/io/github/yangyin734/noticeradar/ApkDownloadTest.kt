package io.github.yangyin734.noticeradar

import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.IOException
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArrayList

class ApkDownloadTest {
    @get:Rule val folder = TemporaryFolder()
    private val bytes = ByteArray(4096) { (it % 251).toByte() }
    private val sha = MessageDigest.getInstance("SHA-256").digest(bytes)
        .joinToString("") { "%02x".format(it) }
    private val requests = CopyOnWriteArrayList<String>()

    @Test fun interruptedDownloadResumesAndVerifiedCacheAvoidsAnotherRequest() {
        val offset = 1000
        withServer({ x, range ->
            if (range.isEmpty()) {
                x.respond(200, bytes.copyOf(offset), bytes.size)
            } else {
                x.respond(206, bytes.copyOfRange(offset, bytes.size), range = "bytes $offset-4095/4096")
            }
        }) { url, target ->
            assertThrows(IOException::class.java) { ApkDownload.fetch(url, target, sha) {} }
            assertFalse(target.exists())
            assertArrayEquals(bytes, ApkDownload.fetch(url, target, sha) {}.readBytes())
            assertArrayEquals(bytes, ApkDownload.fetch(url, target, sha) {}.readBytes())
            assertEquals(listOf("", "bytes=$offset-"), requests)
        }
    }

    @Test fun serverIgnoringRangeRestartsWithoutAppending() {
        withServer({ x, _ -> x.respond(200, bytes) }) { url, target ->
            seedPartial(target)
            assertArrayEquals(bytes, ApkDownload.fetch(url, target, sha) {}.readBytes())
            assertEquals(listOf("bytes=1000-"), requests)
        }
    }

    @Test fun mismatchedRangeIsDiscardedAndRetriedFromZero() {
        withServer({ x, range ->
            if (range.isEmpty()) x.respond(200, bytes)
            else {
                x.respond(206, bytes, range = "bytes 0-4095/4096")
            }
        }) { url, target ->
            seedPartial(target)
            assertArrayEquals(bytes, ApkDownload.fetch(url, target, sha) {}.readBytes())
            assertEquals(listOf("bytes=1000-", ""), requests)
        }
    }

    @Test fun equalLengthCorruptPayloadNeverBecomesAnInstallableFile() {
        val corrupt = bytes.clone().apply { this[100] = 42 }
        withServer({ x, _ -> x.respond(200, corrupt) }) { url, target ->
            target.writeBytes(corrupt)
            assertThrows(IOException::class.java) { ApkDownload.fetch(url, target, sha) {} }
            assertFalse(target.exists())
            assertTrue(target.parentFile!!.listFiles()!!.isEmpty())
        }
    }

    private fun seedPartial(target: java.io.File) {
        target.resolveSibling("${target.name}.$sha.part").writeBytes(bytes.copyOf(1000))
    }

    private fun Socket.respond(code: Int, data: ByteArray, length: Int = data.size, range: String? = null) {
        val header = buildString {
            append("HTTP/1.1 $code Test\r\nContent-Length: $length\r\nConnection: close\r\n")
            if (range != null) append("Content-Range: $range\r\n")
            append("\r\n")
        }
        getOutputStream().apply { write(header.toByteArray(Charsets.US_ASCII)); write(data); flush() }
    }

    private fun withServer(
        respond: (Socket, String) -> Unit,
        test: (URL, java.io.File) -> Unit,
    ) {
        ServerSocket().use { server ->
            server.bind(InetSocketAddress("127.0.0.1", 0))
            kotlin.concurrent.thread(isDaemon = true) {
                while (!server.isClosed) {
                    val socket = try { server.accept() } catch (_: IOException) { break }
                    socket.use {
                        it.soTimeout = 5_000
                        val reader = it.getInputStream().bufferedReader(Charsets.US_ASCII)
                        var range = ""
                        while (true) {
                            val line = reader.readLine()?.takeIf(String::isNotEmpty) ?: break
                            if (line.startsWith("Range:", ignoreCase = true)) range = line.substringAfter(':').trim()
                        }
                        requests += range
                        respond(it, range)
                    }
                }
            }
            test(URL("http://127.0.0.1:${server.localPort}/apk"), folder.root.resolve("app.apk"))
        }
    }
}
