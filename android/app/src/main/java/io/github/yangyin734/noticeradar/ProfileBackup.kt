package io.github.yangyin734.noticeradar

import org.json.JSONArray
import org.json.JSONObject

data class UserProfile(
    val schoolId: String,
    val schoolFile: String,
    val units: Set<String>,
    val watchKeywords: List<String>,
    val muteKeywords: List<String>,
    val fav: Set<String>,
    val themeOverride: Boolean?,
    val followedSchools: List<FollowedSchool> = emptyList(),
)

fun exportProfileJson(
    schoolId: String,
    schoolFile: String,
    units: Set<String>,
    watchKeywords: List<String>,
    muteKeywords: List<String>,
    fav: Set<String>,
    themeOverride: Boolean?,
    followedSchools: List<FollowedSchool> = emptyList(),
): String {
    val root = JSONObject().apply {
        put("app", "notice-radar")
        put("version", 1)
        put("schoolId", schoolId)
        put("schoolFile", schoolFile)
        put("units", JSONArray(units.toList().sorted()))
        put("watchKeywords", JSONArray(watchKeywords))
        put("muteKeywords", JSONArray(muteKeywords))
        put("fav", JSONArray(fav.toList().sorted()))
        put(
            "theme",
            when (themeOverride) {
                true -> "dark"
                false -> "light"
                null -> "system"
            },
        )
        if (followedSchools.isNotEmpty()) {
            val arr = JSONArray()
            followedSchools.forEach { s ->
                arr.put(JSONObject().apply {
                    put("id", s.id)
                    put("name", s.name)
                    put("file", s.file)
                })
            }
            put("followedSchools", arr)
        }
    }
    return root.toString(2)
}

fun importProfileJson(raw: String): Result<UserProfile> = runCatching {
    val obj = JSONObject(raw.trim())
    require(obj.optString("app") == "notice-radar") { "不是校园通知雷达配置文件" }

    fun readStringSet(key: String): Set<String> {
        val arr = obj.optJSONArray(key) ?: return emptySet()
        return (0 until arr.length()).mapNotNull { i ->
            arr.optString(i).trim().takeIf { it.isNotEmpty() && it != "null" }
        }.toSet()
    }

    fun readStringList(key: String): List<String> {
        val arr = obj.optJSONArray(key) ?: return emptyList()
        return (0 until arr.length()).mapNotNull { i ->
            arr.optString(i).trim().takeIf { it.isNotEmpty() && it != "null" }
        }.distinct()
    }

    val themeStr = obj.optString("theme", "system")
    val themeOverride = when (themeStr) {
        "dark" -> true
        "light" -> false
        else -> null
    }
    val schoolId = obj.optString("schoolId").takeIf { it.isNotEmpty() && it != "null" }.orEmpty()
    val schoolFile = obj.optString("schoolFile").takeIf { it.isNotEmpty() && it != "null" }.orEmpty()

    val followedArr = obj.optJSONArray("followedSchools")
    val followedSchools = if (followedArr != null) {
        (0 until followedArr.length()).mapNotNull { i ->
            val o = followedArr.optJSONObject(i) ?: return@mapNotNull null
            val id = o.optString("id").trim().takeIf { it.isNotEmpty() && it != "null" } ?: return@mapNotNull null
            val name = o.optString("name").trim().takeIf { it.isNotEmpty() && it != "null" } ?: id
            val file = o.optString("file").trim().takeIf { it.isNotEmpty() && it != "null" } ?: "$id.json"
            FollowedSchool(id = id, name = name, file = file)
        }.distinctBy { it.id }.take(MAX_FOLLOWED_SCHOOLS)
    } else {
        emptyList()
    }

    UserProfile(
        schoolId = schoolId,
        schoolFile = if (schoolId.isNotEmpty() && schoolFile.isEmpty()) "$schoolId.json" else schoolFile,
        units = readStringSet("units"),
        watchKeywords = readStringList("watchKeywords"),
        muteKeywords = readStringList("muteKeywords"),
        fav = readStringSet("fav"),
        themeOverride = themeOverride,
        followedSchools = followedSchools,
    )
}
