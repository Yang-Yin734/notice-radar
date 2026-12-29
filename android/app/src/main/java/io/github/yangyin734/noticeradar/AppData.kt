package io.github.yangyin734.noticeradar

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.ExecutorCompletionService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

private fun utcNowIso(): String = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
    timeZone = TimeZone.getTimeZone("UTC")
}.format(Date())

/**
 * org.json 的 optString 在字段为 JSON null 时返回字符串 "null"（不是空串），
 * 所以 ifEmpty { null } 拦不住它 —— 列表上会真的多出一个写着 null 的标签，
 * 学校目录里 file="null" 甚至会让 isNullOrEmpty 判定通过、以为这所学校能抓。
 * 凡是从 JSON 取可空字符串都走这里。
 */
private fun JSONObject.optText(key: String): String? =
    optString(key).takeIf { it.isNotEmpty() && it != "null" }

data class NoticeAttachment(val name: String, val url: String)

data class FollowedSchool(val id: String, val name: String, val file: String)

const val MAX_FOLLOWED_SCHOOLS = 5

/** 一条通知。字段与网页版 dashboard-data.json 对齐（unit 只在按校数据里出现）。 */
data class Notice(
    val id: String,
    val title: String,
    val url: String,
    val date: String,
    val tag: String?,
    val sourceId: String,
    val sourceName: String,
    val firstSeenAt: String,
    val unit: String? = null,
    /** 截止日（YYYY-MM-DD），出现在正文里的办事型通知才有；老数据没有这个字段。 */
    val deadline: String? = null,
    val deadlineEvidence: String? = null,
    val school: String = "",
    val attachments: List<NoticeAttachment> = emptyList(),
    val actionUrl: String? = null,
)

data class SourceStat(val sourceId: String, val sourceName: String, val count: Int)

data class ReminderCheck(val at: Long, val result: String)

data class ReminderDiagnostics(
    val status: String,
    val scheduled: ReminderCheck?,
    val manual: ReminderCheck?,
)

data class SourceCheck(
    val name: String,
    val outcome: String,
    val checkedAt: String?,
    val lastSuccessAt: String?,
    val attempts: Int,
    val successes: Int,
    val consecutiveFailures: Int,
) {
    val label: String get() = when (outcome) {
        "ok" -> "解析成功"
        "network" -> "连接失败"
        "timeout" -> "请求超时"
        "restricted" -> "访问受限"
        "http" -> "HTTP 请求失败"
        "empty" -> "未解析出通知"
        else -> "抓取或解析异常"
    }
}

/** 一份数据快照（内置或从镜像拉到的）。 */
data class Snapshot(
    val generatedAt: String,
    val total: Int,
    val items: List<Notice>,
    val bySource: List<SourceStat>,
    val sourceChecks: Map<String, SourceCheck> = emptyMap(),
)

/**
 * 数据源候选，**按新鲜度排**，可达性垫底。
 *
 * 2026-11-03 源码仓库转私有后，数据不再从源码仓库读 —— 私有仓库的 Raw / Pages /
 * jsDelivr 全都要登录（Free 账号的私有仓库也开不了 Pages）。所以所有镜像统一指向
 * 公开的产物仓库 `notice-radar-site`，由 CI 每轮抓完把 `docs/` 同步过去。
 *
 * 顺序为什么这么定：
 *   · notice-radar-site（Pages）—— 唯一真实来源，CI 推完一两分钟就构建好
 *   · raw.githack —— 读同一个仓库，`cache-control: max-age=60`，最近的备份
 *   · statically  —— 走 Cloudflare，时效性尚可
 *   · jsDelivr    —— 最快最稳，但 `@main` 分支别名的响应头是
 *                    `max-age=604800, s-maxage=43200`（7 天 / 12 小时）：实测
 *                    0.15.0 发布 3 小时后它还在返 0.13.0。所以只做兜底，
 *                    旧数据总好过没有。
 *
 * 真正的兜底逻辑在 [refresh]：按顺序试，拿到的 `generatedAt` 比本机还旧就继续试下一个。
 */
private val PILOT_BASE: String = BuildConfig.COS_BASE_URL

private val SITE_DATA_URLS = listOf(
    "https://yang-yin734.github.io/notice-radar-site/dashboard-data.json",
    "https://raw.githack.com/Yang-Yin734/notice-radar-site/main/dashboard-data.json",
    "https://cdn.statically.io/gh/Yang-Yin734/notice-radar-site@main/dashboard-data.json",
    "https://cdn.jsdelivr.net/gh/Yang-Yin734/notice-radar-site@main/dashboard-data.json",
)

val DATA_URLS = if (PILOT_BASE.isNotBlank()) {
    listOf("$PILOT_BASE/mirror/dashboard-data.json") + SITE_DATA_URLS
} else {
    SITE_DATA_URLS
}

/**
 * 国内更新镜像（广州常驻节点静态托管，deploy/update-mirror-sync.sh 每 15 分钟
 * 从官方站点同步并校验 sha256 后落盘）。GitHub Pages 在国内直连经常慢到
 * 下不动 APK，所以版本检查与下载都优先走这里，官方站点做兜底。
 * 明文 HTTP 只对这个地址放行（res/xml/network_security_config.xml）；
 * 下载完整性不靠传输层：UpdateInstaller 仍从官方 HTTPS 清单取 sha256 校验。
 */
const val UPDATE_MIRROR_BASE = "http://1.12.50.71"

val VERSION_URLS = listOf("$UPDATE_MIRROR_BASE/version.json") +
    SITE_DATA_URLS.map { it.substringBefore("dashboard-data.json") + "version.json" }

/**
 * 给镜像 URL 加一个按分钟取整的穿透参数。
 *
 * 为什么必须有：jsDelivr 对 `@main` 分支别名的响应头是
 * `cache-control: public, max-age=604800, s-maxage=43200`（7 天 / 12 小时），
 * 实测 0.15.0 发布 3 小时后，它仍在返回 0.13.0。而 DATA_URLS 的第一项就是它，
 * 于是「检查更新」拿到一个**比当前还旧**的版本号，compareVersions 判为"不更新"，
 * 新版永远推不出去；`dashboard-data.json` 同样被缓存到 12 小时前的样子。
 *
 * 参数按 [slotMinutes] 取整而不是用毫秒：同一时段内多个请求仍命中同一份 CDN 缓存
 * （手机在弱网下会重试，不想每次都打穿），跨过时段才换新。
 */
internal fun bust(url: String, slotMinutes: Int = 5): String {
    val slot = System.currentTimeMillis() / (slotMinutes * 60_000L)
    val sep = if (url.contains('?')) '&' else '?'
    return "$url${sep}v=$slot"
}

/** 公开产物仓库：网页版、通知数据、APK 都落在这里，App 的数据源就是它 */
const val SITE_SLUG = "notice-radar-site"

/** 站点的公开根地址 */
const val SITE_BASE = "https://yang-yin734.github.io/$SITE_SLUG"

/** 公开源码仓库 */
const val REPO_SLUG = "Yang-Yin734/notice-radar"

// ---------------------------------------------------------------- 学校目录（选校功能）

/** 一所学校下的学院/栏目（对应 index.json 里 units[]；count 是当前条数，可能是 0） */
data class SchoolUnit(val name: String, val count: Int)

private val pilotSources = mapOf(
    "zzu.json" to mapOf(
        "csai-notices" to "计算机与人工智能学院",
        "eie-notices" to "电气与信息工程学院",
    ),
    "uestc.json" to mapOf("sem-mba-notices" to "经济与管理学院"),
)

/** 学校目录条目（对应 docs/data/schools/index.json 的 schools[]） */
data class SchoolInfo(
    val id: String,
    val name: String,
    val province: String,
    val city: String,
    val level: String,
    val code: String,
    val pinyin: String,
    val abbr: String,
    val featured: Boolean,
    val tags: List<String>,
    val status: String,
    val file: String?,
    val units: List<SchoolUnit>,
    val total: Int,
) {
    /** 只有 active 才真的能抓到通知；pending 只是目录条目，不能假装能用 */
    val active: Boolean get() = status == "active" && !file.isNullOrEmpty()
    val trial: Boolean get() = status == "trial"

    /** 展示用位置：「四川省 · 成都市」（直辖市与成人高校可能没有城市） */
    val where: String get() = listOf(province, city).filter { it.isNotEmpty() }.joinToString(" · ")

    /** 最值得在列表里露出来的那个标签：双一流是官方标签，其次民办 */
    val tag: String? get() = when {
        tags.contains("双一流") -> "双一流"
        tags.contains("民办") -> "民办"
        else -> null
    }
}

/**
 * 解析学校目录。做成纯函数（只吃字符串）以便 JVM 单测 ——
 * 解析错了会让用户以为"能选"，实则永远收不到通知。
 */
fun parseSchoolIndex(json: String): List<SchoolInfo> {
    return try {
        val arr = JSONObject(json).optJSONArray("schools") ?: JSONArray()
        (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val id = o.optString("id")
            if (id.isEmpty()) return@mapNotNull null
            val unitsArr = o.optJSONArray("units") ?: JSONArray()
            val units = (0 until unitsArr.length()).mapNotNull { j ->
                val u = unitsArr.optJSONObject(j) ?: return@mapNotNull null
                val name = u.optString("name")
                if (name.isEmpty()) null else SchoolUnit(name = name, count = u.optInt("count", 0))
            }
            val tagsArr = o.optJSONArray("tags") ?: JSONArray()
            val tags = (0 until tagsArr.length()).mapNotNull { j -> tagsArr.optString(j).takeIf { it.isNotEmpty() && it != "null" } }
            SchoolInfo(
                id = id,
                name = o.optString("name"),
                province = o.optString("province"),
                city = o.optString("city"),
                level = o.optString("level"),
                // 短 id 的学校会在目录里单列 code；其余学校的 id 就是学校标识码
                code = o.optString("code").ifEmpty { id },
                pinyin = o.optString("pinyin"),
                abbr = o.optString("abbr"),
                featured = o.optBoolean("featured"),
                tags = tags,
                status = o.optString("status"),
                file = o.optText("file"),
                units = units,
                total = o.optInt("total", 0),
            )
        }
    } catch (e: Exception) {
        emptyList()
    }
}

/**
 * 按关键词筛选学校：命中校名 / 省份 / 城市 / 拼音 / 简称 / 学校标识码；
 * 已接入 → 重点高校 → 本科 → 专科 → 成人，再按校名。
 *
 * 关键词为空时给的是「已接入 + 重点高校」，**不是全部**：全国名单有 3167 所，
 * 一次列出来既慢又没法用（用户是来搜的，不是来翻目录的）。
 */
fun searchSchools(list: List<SchoolInfo>, query: String, limit: Int = 40): List<SchoolInfo> {
    val q = query.trim().lowercase()
    val hit = list.filter { s ->
        if (q.isEmpty()) return@filter s.active || s.trial || s.featured
        listOf(s.name, s.province, s.city, s.pinyin, s.abbr, s.code).any { it.lowercase().contains(q) }
    }
    return hit
        .sortedWith(
            compareBy(
                { if (it.active) (if (it.total > 0) 0 else 1) else if (it.trial) 2 else 3 },
                { if (it.featured) 0 else 1 },
                { when (it.level) { "本科" -> 0; "专科" -> 1; else -> 2 } },
                { it.name },
            ),
        )
        .take(limit)
}

/**
 * 「申请接入这所学校」的直达 issue 链接（校名预填）。
 * 全国名单里绝大多数学校还没接入，与其让用户干看着，不如让需求一键变成 issue。
 */
fun requestIssueUrl(schoolName: String): String {
    val title = java.net.URLEncoder.encode("[adapter] $schoolName", "UTF-8")
    val school = java.net.URLEncoder.encode(schoolName, "UTF-8")
    return "https://github.com/$REPO_SLUG/issues/new?template=adapter-request.yml&title=$title&school=$school&body=$school"
}

/** 解析某校的数据文件，返回 (条目数, 学院名列表) —— 切换后用来确认真拿到了数据 */
fun parseSchoolPayload(json: String): Pair<Int, List<String>>? {
    return try {
        val root = JSONObject(json)
        val items = root.optJSONArray("items") ?: return null
        val unitsArr = root.optJSONArray("units") ?: JSONArray()
        val units = (0 until unitsArr.length()).mapNotNull { i ->
            unitsArr.optJSONObject(i)?.optString("name")?.takeIf { it.isNotEmpty() && it != "null" }
        }
        items.length() to units
    } catch (e: Exception) {
        null
    }
}

/**
 * 条目属于哪个学院/栏目：数据里带 unit 就用它，否则按源名「教务处·重要公告」取前缀。
 * 与网页版 unitOf() 同一套规则 —— 两边过滤结果必须一致，否则用户会以为应用"漏通知"。
 */
fun unitOf(n: Notice): String {
    val explicit = n.unit
    if (!explicit.isNullOrEmpty()) return explicit
    return n.sourceName.substringBefore("·").ifEmpty { "其它" }
}

/**
 * 列表过滤（与网页版 visible() 同一套规则）。
 *
 * 刻意做成**纯函数**（只吃数据、不碰界面与网络），这样"选了学校却什么都看不到"这类
 * 最容易被用户当成 bug 的行为，能被 JVM 单测直接钉住：
 *   - 没主动选过学校（schoolId 为空）→ 照旧全部显示，老用户不受影响；
 *   - 选过学校但一个学院都没勾 → **什么都不显示**（界面会提示"请先勾选学院"），
 *     这是产品要求，不能擅自"贴心地"显示全部；
 *   - 勾了学院 → 只看勾选的那些学院/栏目。
 */
@JvmOverloads
fun filterNotices(
    items: List<Notice>,
    query: String,
    sourceFilter: String?,
    favOnly: Boolean,
    fav: Set<String>,
    schoolId: String,
    units: Set<String>,
    muteKeywords: Collection<String> = emptyList(),
): List<Notice> {
    val q = query.trim().lowercase()
    return items.filter { n ->
        (!favOnly || n.id in fav) &&
            (favOnly || muteKeywords.isEmpty() || !matchesAnyKeyword(n, muteKeywords)) &&
            (sourceFilter == null || n.sourceId == sourceFilter) &&
            // 学校必须对上：学院名各校重名（教务处到处都是），只按学院名过滤的话，
            // 全校汇总数据一旦混进来，别校同名学院的通知就会冒充已勾选的显示。
            (schoolId.isEmpty() || (n.school == schoolId && units.isNotEmpty() && unitOf(n) in units)) &&
            (q.isEmpty() || (n.title + " " + (n.tag ?: "") + " " + n.sourceName).lowercase().contains(q))
    }
}

/**
 * 主页栏目 tab 只显示已勾选学院的来源（与网页版 chips 同一规则）。
 * 没主动选过学校 → 全部来源照旧；选过 → 只留范围内条目实际用到的来源，
 * 没勾的学院栏目不出现（点了也只会是空列表）。
 */
fun visibleSources(
    sources: List<SourceStat>,
    items: List<Notice>,
    schoolId: String,
    units: Set<String>,
): List<SourceStat> {
    if (schoolId.isEmpty()) return sources
    val allowed = items
        .filter { it.school == schoolId && unitOf(it) in units }
        .map { it.sourceId }
        .toSet()
    return sources.filter { it.sourceId in allowed }
}

/** 已选学校 + 已勾选学院范围内的条目（统计/角标用）；没选过学校 → 全部 */
fun scopedNotices(items: List<Notice>, schoolId: String, units: Set<String>): List<Notice> =
    if (schoolId.isEmpty()) items
    else items.filter { it.school == schoolId && unitOf(it) in units }

fun labelOf(url: String): String = when {
    url.contains("myqcloud.com") -> "国内镜像"
    url.contains("jsdelivr") -> "jsDelivr 镜像"
    url.contains("statically") -> "Statically 镜像"
    url.contains("githack") -> "githack 镜像"
    url.contains("github.io") -> "GitHub Pages"
    else -> url
}

/** 合并多所已关注学校的快照，按学校+ID 去重并汇总来源统计。 */
fun mergeFollowedSnapshots(snaps: List<Pair<String, Snapshot>>): Snapshot? {
    if (snaps.isEmpty()) return null
    val seen = HashSet<String>()
    val items = mutableListOf<Notice>()
    val bySource = linkedMapOf<String, SourceStat>()
    val checks = linkedMapOf<String, SourceCheck>()
    var latestGen = ""
    for ((schoolId, snap) in snaps) {
        if (snap.generatedAt > latestGen) latestGen = snap.generatedAt
        for (n in snap.items) {
            val normalized = if (n.school.isBlank()) n.copy(school = schoolId) else n
            val key = "${normalized.school}:${normalized.id}"
            if (seen.add(key)) items.add(normalized)
        }
        for (s in snap.bySource) {
            val prev = bySource[s.sourceId]
            bySource[s.sourceId] = if (prev == null) s else prev.copy(count = prev.count + s.count)
        }
        checks.putAll(snap.sourceChecks)
    }
    return Snapshot(
        generatedAt = latestGen,
        total = items.size,
        items = items,
        bySource = bySource.values.toList(),
        sourceChecks = checks,
    )
}

/** 合并当前通知与本地收藏离线快照（切校或断网时收藏内容依然可读）。 */
fun mergeFavoriteNotices(
    current: List<Notice>,
    favIds: Set<String>,
    offlineSnaps: List<Notice>,
): List<Notice> {
    if (favIds.isEmpty()) return emptyList()
    val byId = linkedMapOf<String, Notice>()
    for (n in current) {
        if (n.id in favIds) byId[n.id] = n
    }
    for (n in offlineSnaps) {
        if (n.id in favIds && !byId.containsKey(n.id)) byId[n.id] = n
    }
    return byId.values.toList()
}

fun encodeNoticeListJson(items: List<Notice>): String {
    val arr = JSONArray()
    for (n in items) {
        arr.put(JSONObject().apply {
            put("id", n.id)
            put("title", n.title)
            put("url", n.url)
            put("date", n.date)
            if (n.tag != null) put("tag", n.tag)
            put("sourceId", n.sourceId)
            put("sourceName", n.sourceName)
            put("firstSeenAt", n.firstSeenAt)
            put("school", n.school)
            if (n.unit != null) put("unit", n.unit)
            if (n.deadline != null) put("deadline", n.deadline)
            if (n.deadlineEvidence != null) put("deadlineEvidence", n.deadlineEvidence)
            if (n.actionUrl != null) put("actionUrl", n.actionUrl)
            if (n.attachments.isNotEmpty()) {
                val atts = JSONArray()
                for (a in n.attachments) {
                    atts.put(JSONObject().apply {
                        put("name", a.name)
                        put("url", a.url)
                    })
                }
                put("attachments", atts)
            }
        })
    }
    return arr.toString()
}

fun decodeNoticeListJson(raw: String?): List<Notice> {
    if (raw.isNullOrBlank()) return emptyList()
    return runCatching {
        val wrapped = JSONObject().put("items", JSONArray(raw)).toString()
        Json.parseSnapshot(wrapped)?.items.orEmpty()
    }.getOrDefault(emptyList())
}

object Json {
    fun parseSnapshot(raw: String): Snapshot? {
        return try {
            val root = JSONObject(raw)
            val arr = root.optJSONArray("items") ?: JSONArray()
            val items = (0 until arr.length()).mapNotNull { i ->
                val n = arr.optJSONObject(i) ?: return@mapNotNull null
                val attArr = n.optJSONArray("attachments")
                val attachments = if (attArr != null) {
                    (0 until attArr.length()).mapNotNull { j ->
                        val a = attArr.optJSONObject(j) ?: return@mapNotNull null
                        val aUrl = a.optText("url") ?: return@mapNotNull null
                        if (!aUrl.startsWith("http")) return@mapNotNull null
                        NoticeAttachment(name = a.optText("name") ?: "附件", url = aUrl)
                    }
                } else emptyList()
                Notice(
                    id = n.optString("id"),
                    title = n.optString("title"),
                    url = n.optString("url"),
                    date = n.optString("date"),
                    tag = n.optText("tag"),
                    sourceId = n.optString("sourceId"),
                    sourceName = n.optString("sourceName"),
                    firstSeenAt = n.optString("firstSeenAt"),
                    school = n.optText("school").orEmpty(),
                    unit = n.optText("unit"),
                    deadline = n.optText("deadline"),
                    deadlineEvidence = n.optText("deadlineEvidence"),
                    attachments = attachments,
                    actionUrl = n.optText("actionUrl")?.takeIf { it.startsWith("http") },
                )
            }
            if (items.isEmpty()) {
                null
            } else {
                val srcArr = root.optJSONArray("bySource") ?: JSONArray()
                val bySource = (0 until srcArr.length()).mapNotNull { i ->
                    val s = srcArr.optJSONObject(i) ?: return@mapNotNull null
                    SourceStat(s.optString("sourceId"), s.optString("sourceName"), s.optInt("count"))
                }
                val rawChecks = root.optJSONObject("sourceChecks")
                val checks = rawChecks?.keys()?.asSequence()?.mapNotNull { id ->
                    val c = rawChecks.optJSONObject(id) ?: return@mapNotNull null
                    id to SourceCheck(
                        c.optText("name") ?: id, c.optString("outcome"), c.optText("checkedAt"),
                        c.optText("lastSuccessAt"), c.optInt("attempts"), c.optInt("successes"),
                        c.optInt("consecutiveFailures"),
                    )
                }?.toMap().orEmpty()
                Snapshot(root.optString("generatedAt"), root.optInt("total", items.size), items, bySource, checks)
            }
        } catch (e: Exception) {
            null
        }
    }
}

/** 网络抓取（只用 HttpURLConnection，不引第三方库）。 */
object Net {
    private val mirrors = Executors.newFixedThreadPool(12)

    /** 并行请求镜像，按完成顺序交给调用方，超时或已有结果时结束等待。 */
    fun <T> fromMirrors(
        urls: List<String>,
        budgetMs: Long,
        fetch: (String) -> T?,
        accept: (T) -> Boolean,
    ) {
        val results = ExecutorCompletionService<T?>(mirrors)
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(budgetMs)
        val requests = urls.map { url -> results.submit(java.util.concurrent.Callable { fetch(url) }) }
        try {
            repeat(urls.size) {
                val left = deadline - System.nanoTime()
                if (left <= 0) return
                val completed = results.poll(left, TimeUnit.NANOSECONDS) ?: return
                val result = try {
                    completed.get()
                } catch (_: java.util.concurrent.ExecutionException) {
                    null
                }
                if (result != null && accept(result)) return
            }
        } finally {
            requests.forEach { it.cancel(true) }
        }
    }

    fun get(url: String, timeoutMs: Int = 12000): String? = try {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = timeoutMs
            readTimeout = timeoutMs
            setRequestProperty("Accept", "application/json")
            // 全国学校目录有 500 KB 上下：镜像站都支持 gzip，不声明的话手机要下全量。
            // 只在自己声明了、且响应确实带 Content-Encoding: gzip 时才解压，避免解错。
            setRequestProperty("Accept-Encoding", "gzip")
            setRequestProperty("User-Agent", "notice-radar-app")
            // 配合 bust() 使用：让中间层知道我们要现成的。有的 CDN 认这个头，有的只认 query。
            setRequestProperty("Cache-Control", "no-cache")
            // Android 的 HttpURLConnection 默认会走 OkHttp 的 HTTP 缓存时，用 no-cache 会被它拦住；
            // 这里显式声明按响应头走，不做本地强缓存。
            useCaches = false
        }
        try {
            conn.inputStream.use { raw ->
                val gzipped = conn.contentEncoding?.contains("gzip", ignoreCase = true) == true
                val stream = if (gzipped) java.util.zip.GZIPInputStream(raw) else raw
                stream.bufferedReader().use(BufferedReader::readText)
            }
        } finally {
            conn.disconnect()
        }
    } catch (e: Exception) {
        null
    }
}

/**
 * 应用状态：内置数据 / 本机缓存 / 已读收藏 / 令牌 / 主题 / 推送开关。
 * 全部存 SharedPreferences，不联网也能用。
 */
class Store(private val ctx: Context) {

    private val prefs = ctx.getSharedPreferences("notice-radar", Context.MODE_PRIVATE)
    private val assets = ctx.assets

    // ---------- 数据 ----------
    fun bundled(): Snapshot? = try {
        assets.open("data/dashboard-data.json").bufferedReader().use(BufferedReader::readText).let(Json::parseSnapshot)
    } catch (e: Exception) {
        null
    }

    fun cached(): Snapshot? = prefs.getString("dataJson", null)?.let(Json::parseSnapshot)

    fun cache(raw: String, source: String) {
        prefs.edit().putString("dataJson", raw).putString("dataSource", source)
            .putLong("dataAt", System.currentTimeMillis()).apply()
    }

    var dataSource: String
        get() = prefs.getString("dataSource", "内置数据") ?: "内置数据"
        set(value) = prefs.edit().putString("dataSource", value).apply()

    fun dataAt(): Long = prefs.getLong("dataAt", 0L)

    /**
     * 按镜像顺序拉数据，返回（快照, 来源标签）或 null（全失败）。
     *
     * 「第一个能解析的就用」这条规则还不够 —— githack 虽然响应头写 `max-age=60`，
     * 实测它的边缘缓存比声明的时间长（推了 0.15.1 之后 5 分钟仍返 0.15.0 的数据）。
     * 所以这里加一道新鲜度判断：拿到的 `generatedAt` 若比本机已有的还旧，就继续试下一个镜像，
     * 都试完仍不如本机就退回本机已有的那份 —— 宁可用缓存，也不要用更旧的数据覆盖。
     */
    fun refresh(preferLatest: Boolean = false): Pair<Snapshot, String>? {
        val knownAt = cached()?.generatedAt ?: bundled()?.generatedAt
        var best: Triple<String, Snapshot, String>? = null
        Net.fromMirrors(DATA_URLS, 8000, fetch = { url ->
            val raw = Net.get(bust(url), 6000) ?: return@fromMirrors null
            val snap = Json.parseSnapshot(raw) ?: return@fromMirrors null
            val label = labelOf(url)
            Triple(raw, snap, label)
        }, accept = { candidate ->
            val at = candidate.second.generatedAt
            if ((knownAt == null || at >= knownAt) &&
                (best == null || at > best!!.second.generatedAt)) best = candidate
            best != null && !preferLatest
        })
        best?.let { (raw, snap, label) ->
            cache(raw, label)
            return snap to label
        }
        return null
    }

    // ------------------------------------------------ 选校：偏好 + 数据拉取

    /** 已选学校 id（空 = 没主动选过 → 继续显示默认数据，老用户不受影响） */
    var schoolId: String
        get() = prefs.getString("schoolId", "") ?: ""
        set(value) {
            synchronized(notificationPrefsLock) {
                val editor = prefs.edit().putString("schoolId", value)
                if (value != schoolId) editor.putString("notifySince", utcNowIso())
                editor.apply()
            }
        }

    /**
     * 已选学校的数据文件名（如 uestc.json）。
     * 单独记一份是**为了离线也能恢复**：冷启动时不必先联网取目录就知道该读哪个文件。
     */
    var schoolFile: String
        get() = prefs.getString("schoolFile", "") ?: ""
        set(value) {
            synchronized(notificationPrefsLock) {
                val editor = prefs.edit().putString("schoolFile", value)
                if (value != schoolFile) editor.putString("notifySince", utcNowIso())
                editor.apply()
            }
        }

    /**
     * 已勾选的学院/栏目，按学校分别记（空集合 = 全不选，这是产品要求的默认值）。
     * 学院名各校重名，全局一份勾选会串到别的学校——没勾的学院因此"自己冒出来"。
     * 老版本只有全局一份：它属于当时选的那所学校，读的时候迁过去，不丢勾选。
     */
    fun schoolUnits(forSchoolId: String = schoolId): Set<String> {
        if (forSchoolId.isEmpty()) return emptySet()
        prefs.getStringSet("schoolUnits:$forSchoolId", null)?.let { return HashSet(it) }
        if (forSchoolId == schoolId) {
            val legacy = prefs.getStringSet("schoolUnits", null)
            if (legacy != null) return HashSet(legacy)
        }
        return emptySet()
    }

    fun saveSchoolUnits(units: Set<String>, forSchoolId: String = schoolId) {
        if (forSchoolId.isEmpty()) return
        synchronized(notificationPrefsLock) {
            val editor = prefs.edit().putStringSet("schoolUnits:$forSchoolId", HashSet(units))
            if (forSchoolId == schoolId) {
                editor.putStringSet("schoolUnits", HashSet(units))
                if (units != schoolUnits()) editor.putString("notifySince", utcNowIso())
            }
            editor.apply()
        }
    }

    /** 学校目录：优先拉取轻量 active-index.json 与内置 3167 校目录合并（省流量、秒开），失败回退全量 index.json */
    fun fetchSchoolIndex(): List<SchoolInfo> {
        var result: Pair<List<SchoolInfo>, Boolean>? = null
        var isLightIndex = false
        Net.fromMirrors(schoolUrls("active-index.json"), 6000, fetch = { url ->
            val raw = Net.get(bust(url), 4500) ?: return@fromMirrors null
            val entries = parseSchoolIndex(raw).takeIf { it.isNotEmpty() } ?: return@fromMirrors null
            val hasTrial = JSONObject(raw).optJSONObject("counts")?.has("trial") == true
            entries to hasTrial
        }, accept = { result = it; isLightIndex = true; true })

        if (result == null) {
            Net.fromMirrors(schoolUrls("index.json"), 8000, fetch = { url ->
                val raw = Net.get(bust(url), 6000) ?: return@fromMirrors null
                val entries = parseSchoolIndex(raw).takeIf { it.isNotEmpty() } ?: return@fromMirrors null
                val hasTrial = JSONObject(raw).optJSONObject("counts")?.has("trial") == true
                entries to hasTrial
            }, accept = { result = it; isLightIndex = false; true })
        }

        val online = result
        val bundled = if (online == null || isLightIndex || !online.second) bundledSchoolIndex() else emptyList()
        val mergedBase = when {
            online == null -> bundled
            isLightIndex && bundled.isNotEmpty() -> {
                val activeById = online.first.associateBy { it.id }
                val baseIds = bundled.map { it.id }.toHashSet()
                bundled.map { activeById[it.id] ?: it } + online.first.filterNot { it.id in baseIds }
            }
            else -> online.first
        }
        val localTrials = bundled.filter { it.trial }.associateBy { it.id }
        return mergedBase.map { entry ->
            // 旧目录没有试运行字段。新目录发布后，以线上状态为准。
            val school = if (online?.second == false && entry.status == "pending") {
                localTrials[entry.id] ?: entry
            } else entry
            val sources = pilotSources[school.file] ?: return@map school
            val existingNames = school.units.map { it.name }.toSet()
            val counts = cachedPilot(school.file.orEmpty())?.items.orEmpty().groupingBy(::unitOf).eachCount()
            val extra = sources.values.filterNot { it in existingNames }
                .map { SchoolUnit(it, counts[it] ?: 0) }
            school.copy(units = school.units + extra)
        }
    }

    /** 打包在 APK 里的学校目录（没有就返回空表，界面据此提示"取不到"） */
    fun bundledSchoolIndex(): List<SchoolInfo> = try {
        assets.open("data/schools/index.json").bufferedReader().use(BufferedReader::readText)
            .let(::parseSchoolIndex)
    } catch (e: Exception) {
        emptyList()
    }

    /** 打包在 APK 里的某校数据（离线切换学校用） */
    fun bundledSchool(file: String): Snapshot? = try {
        assets.open("data/schools/$file").bufferedReader().use(BufferedReader::readText)
            .let(Json::parseSnapshot)
    } catch (e: Exception) {
        null
    }

    /** 上次成功拉到的某校数据（只在文件对得上时才用，避免串校） */
    fun cachedSchool(file: String): Snapshot? {
        val base = cachedSchoolBase(file)
        val pilot = cachedPilot(file) ?: return base
        return mergePilot(base ?: bundledSchool(file), pilot)
    }

    private fun cachedSchoolBase(file: String): Snapshot? =
        if (file.isNotEmpty() && prefs.getString("schoolFile", "") == file) {
            prefs.getString("schoolDataJson", null)?.let(Json::parseSnapshot)
        } else {
            null
        }

    private fun cachedPilot(file: String): Snapshot? =
        if (file in pilotSources) prefs.getString("pilotData:$file", null)?.let(Json::parseSnapshot) else null

    private fun mergePilot(base: Snapshot?, pilot: Snapshot?): Snapshot? {
        if (pilot == null) return base
        val items = sortNoticesByDate(
            (base?.items.orEmpty() + pilot.items).distinctBy { it.id },
        )
        val bySource = items.groupBy { it.sourceId }.map { (id, entries) ->
            SourceStat(id, entries.first().sourceName, entries.size)
        }
        val checks = base?.sourceChecks.orEmpty().toMutableMap()
        pilot.sourceChecks.forEach { (id, check) ->
            if (check.checkedAt.orEmpty() >= checks[id]?.checkedAt.orEmpty()) checks[id] = check
        }
        return Snapshot(maxOf(base?.generatedAt.orEmpty(), pilot.generatedAt), items.size, items, bySource, checks)
    }

    private fun cacheSchool(file: String, raw: String, source: String) {
        prefs.edit()
            .putString("schoolFile", file)
            .putString("schoolDataJson", raw)
            .putString("schoolSource", source)
            .putLong("schoolAt", System.currentTimeMillis())
            .apply()
    }

    fun schoolSource(): String = prefs.getString("schoolSource", "") ?: ""

    fun schoolAt(): Long = prefs.getLong("schoolAt", 0L)

    /**
     * 拉某校的数据文件：网络（按镜像顺序）→ 本机缓存 → APK 内置。
     * 三级兜底是刻意的：用户选了学校之后，**哪怕离线也不该突然变回默认学校的数据**。
     */
    fun refreshSchool(file: String, onlineOnly: Boolean = false, requiredUnits: Set<String> = emptySet()): Pair<Snapshot, String>? {
        if (file.isEmpty()) return null
        val cachedBase = cachedSchoolBase(file)
        val bundled = bundledSchool(file)
        val knownAt = cachedBase?.generatedAt ?: bundled?.generatedAt
        var result: Triple<String, Snapshot, String>? = null
        Net.fromMirrors(schoolUrls(file), 8000, fetch = { url ->
            val raw = Net.get(bust(url), 6000) ?: return@fromMirrors null
            val snap = Json.parseSnapshot(raw) ?: return@fromMirrors null
            Triple(raw, snap, labelOf(url))
        }, accept = {
            val fresh = knownAt == null || it.second.generatedAt >= knownAt
            if (fresh && (result == null || it.second.generatedAt > result!!.second.generatedAt)) result = it
            fresh && !onlineOnly
        })
        val onlineBase = result
        onlineBase?.let { (raw, _, label) ->
            if (schoolFile == file) cacheSchool(file, raw, label)
        }

        val cachedPilot = cachedPilot(file)
        val sources = pilotSources[file]
        var onlinePilot: Snapshot? = null
        if (PILOT_BASE.isNotBlank() && sources != null) {
            val raw = Net.get(bust("$PILOT_BASE/$file"), 2500)
            val snapshot = raw?.let(Json::parseSnapshot)
            if (raw != null && snapshot != null && snapshot.generatedAt.isNotBlank() &&
                snapshot.generatedAt >= cachedPilot?.generatedAt.orEmpty() &&
                snapshot.items.all { it.id.isNotBlank() && sources[it.sourceId] == unitOf(it) }
            ) {
                prefs.edit().putString("pilotData:$file", raw).apply()
                onlinePilot = snapshot
            }
        }

        if (onlineOnly && onlineBase == null &&
            (onlinePilot == null || !pilotCoversNotificationUnits(requiredUnits, sources.orEmpty().values))
        ) return null
        val snapshot = if (onlineOnly) mergePilot(onlineBase?.second, onlinePilot)
        else mergePilot(onlineBase?.second ?: cachedBase ?: bundled, onlinePilot ?: cachedPilot)
        return snapshot?.let { it to schoolRefreshLabel(onlineBase?.third, onlinePilot != null, cachedBase != null || cachedPilot != null) }
    }

    private fun schoolRefreshLabel(base: String?, hasPilot: Boolean, hasCache: Boolean): String =
        when {
            hasPilot && base != null -> "$base + 广州试点"
            hasPilot -> "广州试点"
            base != null -> base
            hasCache -> "本机缓存"
            else -> "内置数据"
        }

    fun reminderDiagnostics(): ReminderDiagnostics = ReminderDiagnostics(
        prefs.getString("reminderStatus", "").orEmpty(),
        readReminderCheck("scheduled"),
        readReminderCheck("manual"),
    )

    private fun readReminderCheck(kind: String): ReminderCheck? {
        val at = prefs.getLong("reminder:$kind:at", 0L)
        if (at == 0L) return null
        return ReminderCheck(at, prefs.getString("reminder:$kind:result", "").orEmpty())
    }

    fun saveReminderStatus(message: String) {
        prefs.edit().putString("reminderStatus", message).apply()
    }

    fun completeReminderCheck(message: String, manual: Boolean) {
        val kind = if (manual) "manual" else "scheduled"
        prefs.edit().putString("reminderStatus", message)
            .putLong("reminder:$kind:at", System.currentTimeMillis())
            .putString("reminder:$kind:result", message)
            .apply()
    }

    fun observeReminderDiagnostics(onChange: (ReminderDiagnostics) -> Unit): () -> Unit {
        val listener = android.content.SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
            if (key == "reminderStatus" || key?.startsWith("reminder:") == true) onChange(reminderDiagnostics())
        }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        return { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }

    /** 把 dashboard-data.json 的地址换成 data/schools/<file>（与网页端同一套推导，四个镜像都能用） */
    private fun schoolUrls(file: String): List<String> =
        DATA_URLS.map { it.substringBefore("dashboard-data.json") + "data/schools/" + file }

    /**
     * 所有镜像里**最新**的版本号（全都取不到才返回 null）。
     *
     * 原先是「按顺序取第一个成功的」—— 于是 jsDelivr 的 12 小时缓存直接决定了
     * 整个更新体系：它返 0.13.0，用户装 0.14.0，compareVersions 判"已是最新"，
     * 0.15.0 发出去也没人收到提示。改成取最大值后，任何一个镜像拿到新版就算数。
     */
    fun remoteVersion(): String? {
        var best: String? = null
        Net.fromMirrors(VERSION_URLS, 6500, fetch = { url ->
            val raw = Net.get(bust(url), 4500) ?: return@fromMirrors null
            runCatching { JSONObject(raw).optString("version") }.getOrNull()?.takeIf { it.isNotEmpty() }
        }, accept = { version ->
            if (best == null || compareVersions(version, best!!) > 0) best = version
            false
        })
        return best
    }

    fun appVersion(): String = try {
        ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: "?"
    } catch (e: Exception) {
        "?"
    }

    /** 用户关掉过的"新版本提示"对应的版本号（每个新版本只提示一次） */
    var dismissedUpdateVersion: String
        get() = prefs.getString("dismissedUpdateVersion", "") ?: ""
        set(value) = prefs.edit().putString("dismissedUpdateVersion", value).apply()

    /**
     * 下载地址：国内镜像优先（广州节点），官方站点兜底。
     * UpdateInstaller 会按这个顺序逐个尝试，并用官方 HTTPS 清单的
     * sha256 校验下载结果，镜像被篡改也装不上。
     */
    fun apkUrl(): String = "$UPDATE_MIRROR_BASE/notice-radar.apk"

    // ---------- 已读 / 收藏 + 离线快照 ----------
    fun readIds(): MutableSet<String> = HashSet(prefs.getStringSet("read", emptySet()) ?: emptySet())
    fun favIds(): MutableSet<String> = HashSet(prefs.getStringSet("fav", emptySet()) ?: emptySet())
    fun saveRead(ids: Set<String>) = prefs.edit().putStringSet("read", HashSet(ids)).apply()
    fun saveFav(ids: Set<String>) = prefs.edit().putStringSet("fav", HashSet(ids)).apply()

    private fun favSnapshotFile() = java.io.File(ctx.filesDir, "fav-snapshots.json")

    fun favSnapshots(): List<Notice> = runCatching {
        val f = favSnapshotFile()
        if (!f.isFile) emptyList() else decodeNoticeListJson(f.readText(Charsets.UTF_8))
    }.getOrDefault(emptyList())

    fun saveFavSnapshot(notice: Notice) {
        val cur = favSnapshots().filterNot { it.id == notice.id }
        val next = (listOf(notice) + cur).take(200)
        runCatching { favSnapshotFile().writeText(encodeNoticeListJson(next), Charsets.UTF_8) }
    }

    fun removeFavSnapshot(id: String) {
        val next = favSnapshots().filterNot { it.id == id }
        runCatching { favSnapshotFile().writeText(encodeNoticeListJson(next), Charsets.UTF_8) }
    }

    fun clearFavSnapshots() {
        runCatching { favSnapshotFile().delete() }
    }

    // ---------- 多校关注（上限 5 所） ----------
    fun followedSchools(): List<FollowedSchool> {
        val raw = prefs.getString("followed_schools", null) ?: return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { i ->
                val o = arr.optJSONObject(i) ?: return@mapNotNull null
                val id = o.optText("id") ?: return@mapNotNull null
                FollowedSchool(id = id, name = o.optText("name") ?: id, file = o.optText("file") ?: "$id.json")
            }.distinctBy { it.id }.take(MAX_FOLLOWED_SCHOOLS)
        }.getOrDefault(emptyList())
    }

    fun saveFollowedSchools(list: List<FollowedSchool>) {
        val trimmed = list.distinctBy { it.id }.take(MAX_FOLLOWED_SCHOOLS)
        val arr = JSONArray()
        for (s in trimmed) {
            arr.put(JSONObject().apply {
                put("id", s.id)
                put("name", s.name)
                put("file", s.file)
            })
        }
        prefs.edit().putString("followed_schools", arr.toString()).apply()
    }

    fun refreshFollowedSchools(schools: List<FollowedSchool> = followedSchools()): Snapshot? {
        if (schools.isEmpty()) return null
        val collected = schools.mapNotNull { s ->
            val snap = refreshSchool(s.file)?.first ?: cachedSchool(s.file) ?: bundledSchool(s.file)
            if (snap != null) s.id to snap else null
        }
        return mergeFollowedSnapshots(collected)
    }

    // ---------- 个人关键词过滤（仅存本机） ----------
    var watchKeywords: List<String>
        get() = parseKeywords(prefs.getString("watchKeywords", "").orEmpty())
        set(value) = prefs.edit().putString("watchKeywords", formatKeywords(value)).apply()

    var muteKeywords: List<String>
        get() = parseKeywords(prefs.getString("muteKeywords", "").orEmpty())
        set(value) = prefs.edit().putString("muteKeywords", formatKeywords(value)).apply()

    fun remindedDeadlines(): Set<String> =
        HashSet(prefs.getStringSet("remindedDeadlines", emptySet()) ?: emptySet())

    fun markDeadlinesReminded(keys: Collection<String>) {
        if (keys.isEmpty()) return
        val merged = (remindedDeadlines().toList() + keys).distinct().takeLast(500).toSet()
        prefs.edit().putStringSet("remindedDeadlines", merged).apply()
    }

    fun rssFeedUrl(school: String = schoolId): String =
        if (school.isNotBlank()) "$SITE_BASE/feeds/$school.xml" else "$SITE_BASE/feed.xml"

    fun calendarFeedUrl(school: String = schoolId): String =
        if (school.isNotBlank()) "$SITE_BASE/calendars/$school.ics" else "$SITE_BASE/calendar.ics"

    fun exportProfile(currentFav: Set<String> = favIds()): String = exportProfileJson(
        schoolId = schoolId,
        schoolFile = schoolFile,
        units = schoolUnits(),
        watchKeywords = watchKeywords,
        muteKeywords = muteKeywords,
        fav = currentFav,
        themeOverride = themeOverride,
        followedSchools = followedSchools(),
    )

    fun applyProfile(profile: UserProfile) {
        synchronized(notificationPrefsLock) {
            prefs.edit()
                .putString("schoolId", profile.schoolId)
                .putString("schoolFile", profile.schoolFile)
                .putStringSet("schoolUnits", HashSet(profile.units))
                .putStringSet("schoolUnits:${profile.schoolId}", HashSet(profile.units))
                .putString("notifySince", utcNowIso())
                .apply()
        }
        watchKeywords = profile.watchKeywords
        muteKeywords = profile.muteKeywords
        saveFav(profile.fav)
        if (profile.followedSchools.isNotEmpty()) saveFollowedSchools(profile.followedSchools)
        themeOverride = profile.themeOverride
    }

    // ---------- 后台提醒 ----------
    private companion object {
        val notificationPrefsLock = Any()
        const val QUEUE_KEY = "noticeQueue.v1"
    }

    internal fun notificationSubscription(): NotificationSubscription = synchronized(notificationPrefsLock) {
        val since = notificationTime(prefs.getString("notifySince", "").orEmpty()) ?: run {
            val initial = utcNowIso()
            prefs.edit().putString("notifySince", initial).apply()
            checkNotNull(notificationTime(initial))
        }
        NotificationSubscription(schoolId, schoolFile, schoolUnits(), since)
    }

    internal fun <T> withNotificationSubscription(subscription: NotificationSubscription, action: () -> T): T? =
        synchronized(notificationPrefsLock) {
            if (notificationSubscription() == subscription) action() else null
        }

    internal fun readNotificationQueue(): NotificationQueue = NotificationQueue.decode(
        prefs.getString(QUEUE_KEY, null),
        prefs.getStringSet("notified", emptySet()).orEmpty(),
    )

    internal fun saveNotificationQueue(queue: NotificationQueue): Boolean =
        prefs.edit().putString(QUEUE_KEY, queue.encode()).commit()

    internal fun hasRequestedNotificationPermission(): Boolean =
        prefs.getBoolean("notificationPermissionRequested", false)

    internal fun recordNotificationPermissionRequest() {
        prefs.edit().putBoolean("notificationPermissionRequested", true).apply()
    }

    // ---------- 主题 ----------
    /** null = 跟随系统 */
    var themeOverride: Boolean?
        get() = if (!prefs.contains("darkOverride")) null else prefs.getBoolean("darkOverride", false)
        set(value) {
            if (value == null) prefs.edit().remove("darkOverride").apply()
            else prefs.edit().putBoolean("darkOverride", value).apply()
        }

}
