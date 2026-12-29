package io.github.yangyin734.noticeradar

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import io.github.yangyin734.noticeradar.ui.AppColors
import io.github.yangyin734.noticeradar.ui.AppTypography
import io.github.yangyin734.noticeradar.ui.DarkScheme
import io.github.yangyin734.noticeradar.ui.Hairline
import io.github.yangyin734.noticeradar.ui.LightScheme
import io.github.yangyin734.noticeradar.ui.Shape
import io.github.yangyin734.noticeradar.ui.Space
import io.github.yangyin734.noticeradar.ui.Type
import io.github.yangyin734.noticeradar.ui.tagColor
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

// ---------------------------------------------------------------- 主题
//
// 色板 / 字阶 / 圆角 / 间距 / 图标全部迁到 ui/Tokens.kt（设计令牌），这里不再定义任何色值。
// 改 UI 前先读那个文件顶部的硬规则：1 个强调色、5 级字阶、3 个圆角、0 阴影只看描边。

// ---------------------------------------------------------------- 根界面

@Composable
fun NoticeRadarApp(store: Store, updateRequests: Int = 0) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    var tab by remember { mutableStateOf(0) }
    var snapshot by remember { mutableStateOf<Snapshot?>(null) }
    var query by remember { mutableStateOf("") }
    var sourceFilter by remember { mutableStateOf<String?>(null) }
    var read by remember { mutableStateOf(store.readIds()) }
    var fav by remember { mutableStateOf(store.favIds()) }
    var refreshing by remember { mutableStateOf(false) }
    var toast by remember { mutableStateOf<String?>(null) }
    // 深浅色必须放在 Compose 的可观察状态里：以前直接读 store.themeOverride（SharedPreferences 的
    // 普通属性），写进去不会触发重组，于是"点了没反应、得再按一下刷新"才看到变化。
    var darkOverride by remember { mutableStateOf(store.themeOverride) }
    // 首次使用提示：本次打开里点过"知道了"就收起
    var openSchoolPicker by remember { mutableStateOf(false) }
    // 新版本提示：打开应用就并行检查一次，有新版即在首页提示
    var updateVersion by remember { mutableStateOf<String?>(null) }
    var latestRemoteVersion by remember { mutableStateOf<String?>(null) }
    var versionChecked by remember { mutableStateOf(false) }

    LaunchedEffect(updateRequests) {
        if (BuildConfig.ENABLE_SELF_UPDATE && updateRequests > 0) {
            tab = 0
            val remote = withContext(Dispatchers.IO) { store.remoteVersion() }
            versionChecked = true
            if (remote != null) latestRemoteVersion = remote
            if (remote != null && compareVersions(remote, store.appVersion()) > 0) {
                updateVersion = remote
            } else {
                toast = if (remote == null) "连不上版本服务器，稍后再试" else "当前已是最新版本（v${store.appVersion()}）"
            }
        }
    }
    // 选校：学校 id / 已勾选学院 / 学校目录。全部只在本机记忆（schoolId 为空 = 没主动选过）
    var schoolId by remember { mutableStateOf(store.schoolId) }
    var units by remember { mutableStateOf(store.schoolUnits()) }
    var watchKeywords by remember { mutableStateOf(store.watchKeywords) }
    var muteKeywords by remember { mutableStateOf(store.muteKeywords) }
    var followedSchools by remember { mutableStateOf(store.followedSchools()) }
    var followFilterId by remember { mutableStateOf<String?>(null) }
    var followedSnapshot by remember { mutableStateOf<Snapshot?>(null) }
    var favSnapshots by remember { mutableStateOf(store.favSnapshots()) }
    var schoolIndex by remember { mutableStateOf<List<SchoolInfo>?>(null) }
    var indexLoading by remember { mutableStateOf(false) }
    val schoolName = schoolIndex?.firstOrNull { it.id == schoolId }?.name ?: schoolId

    fun refreshWidgets() = DeadlineWidgetProvider.refreshAll(context)

    fun toggleFollowSchool(s: SchoolInfo) {
        val file = s.file ?: return
        val cur = followedSchools
        val next = if (cur.any { it.id == s.id }) {
            cur.filterNot { it.id == s.id }
        } else {
            if (cur.size >= MAX_FOLLOWED_SCHOOLS) {
                toast = "最多同时关注 $MAX_FOLLOWED_SCHOOLS 所学校"
                return
            }
            cur + FollowedSchool(id = s.id, name = s.name, file = file)
        }
        followedSchools = next
        store.saveFollowedSchools(next)
        if (followFilterId != null && next.none { it.id == followFilterId }) followFilterId = null
        toast = if (next.any { it.id == s.id }) "已关注 ${s.name}" else "已取消关注 ${s.name}"
        if (next.size > 1) {
            scope.launch {
                val merged = withContext(Dispatchers.IO) { store.refreshFollowedSchools(next) }
                if (merged != null) followedSnapshot = merged
            }
        } else {
            followedSnapshot = null
        }
    }

    // 打开：先用内置/缓存（零网络），再静默尝试镜像，同时并行检查新版本。
    // 选过学校的用户，直接恢复**那所学校**的数据 —— 不能因为重启就悄悄变回默认学校。
    LaunchedEffect(Unit) {
        val bundled = store.bundled()
        val cached = store.cached()
        snapshot = when {
            cached != null && bundled != null && cached.generatedAt > bundled.generatedAt -> cached
            cached != null && bundled == null -> cached
            else -> bundled
        }
        // 离线也先给"上次那所学校"的缓存/内置数据，避免闪回默认学校
        if (store.schoolId.isNotEmpty() && store.schoolFile.isNotEmpty()) {
            (store.cachedSchool(store.schoolFile) ?: store.bundledSchool(store.schoolFile))?.let { snapshot = it }
        }
        if (BuildConfig.ENABLE_SELF_UPDATE) {
            launch(Dispatchers.IO) {
                val remote = store.remoteVersion()
                withContext(Dispatchers.Main) {
                    versionChecked = true
                    if (remote != null) {
                        latestRemoteVersion = remote
                        if (compareVersions(remote, store.appVersion()) > 0) {
                            updateVersion = remote
                        }
                    }
                }
            }
        }
        withContext(Dispatchers.IO) {
            val follows = store.followedSchools()
            if (follows.size > 1) {
                store.refreshFollowedSchools(follows)?.let { merged ->
                    withContext(Dispatchers.Main) { followedSnapshot = merged }
                }
            }
            val selected = store.schoolId
            if (selected.isNotEmpty()) {
                // schoolFile 缺失（老数据/异常）时用目录补上，否则读不到该校数据
                val file = store.schoolFile.ifEmpty {
                    store.fetchSchoolIndex().firstOrNull { it.id == selected }?.file ?: ""
                }
                if (file.isNotEmpty()) {
                    store.schoolFile = file
                    val fresh = store.refreshSchool(file)
                    if (fresh != null) {
                        withContext(Dispatchers.Main) {
                            snapshot = fresh.first
                            refreshWidgets()
                        }
                    }
                }
            } else {
                val fresh = store.refresh()
                if (fresh != null) {
                    val (snap, _) = fresh
                    val current = snapshot?.generatedAt ?: ""
                    if (snap.generatedAt > current) {
                        withContext(Dispatchers.Main) {
                            snapshot = snap
                            refreshWidgets()
                            toast = "已更新 ${snap.items.size} 条"
                        }
                    }
                }
            }
        }
    }

    /** 读学校目录（进"设置 → 学校/学院"时才真的去请求；失败就给内置目录） */
    fun loadSchoolIndex() {
        if (indexLoading) return
        indexLoading = true
        scope.launch {
            if (schoolIndex == null) {
                val bundled = withContext(Dispatchers.IO) { store.bundledSchoolIndex() }
                if (bundled.isNotEmpty()) schoolIndex = bundled
            }
            val list = withContext(Dispatchers.IO) { store.fetchSchoolIndex() }
            indexLoading = false
            if (list.isNotEmpty()) schoolIndex = list
            else if (schoolIndex == null) toast = "学校目录取不到，稍后再试"
        }
    }

    /** 切换学校：立刻拉该校数据；失败就保持原样并提示（绝不清空已有通知） */
    fun switchSchool(school: SchoolInfo) {
        val file = school.file ?: return
        scope.launch {
            refreshing = true
            val fresh = withContext(Dispatchers.IO) { store.refreshSchool(file) }
            refreshing = false
            if (fresh == null) {
                toast = "暂未获取到「${school.name}」数据"
                return@launch
            }
            store.schoolId = school.id
            store.schoolFile = file
            schoolId = school.id
            // 勾选按学校记：切过去用那所学校自己的勾选，别把上一所的串过来
            units = store.schoolUnits(school.id)
            snapshot = fresh.first
            sourceFilter = null
            refreshWidgets()
            toast = "已切换到 ${school.name}"
        }
    }

    LaunchedEffect(toast) {
        if (toast != null) {
            kotlinx.coroutines.delay(2400)
            toast = null
        }
    }

    val dark = darkOverride ?: isSystemInDarkTheme()

    MaterialTheme(
        colorScheme = if (dark) DarkScheme else LightScheme,
        typography = AppTypography,
    ) {
        Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            Scaffold(
                containerColor = MaterialTheme.colorScheme.background,
                bottomBar = {
                    // 底栏与页面同色、只用一条细线隔开：纸的页脚不会自带一块灰色。
                    Column(Modifier.background(AppColors.bg)) {
                        Box(Modifier.fillMaxWidth().height(Hairline).background(AppColors.line))
                        NavigationBar(
                            containerColor = AppColors.bg,
                            tonalElevation = 0.dp,
                        ) {
                        // 图标必须是矢量而不是 emoji：不同 ROM 的 emoji 字形完全不同，
                        // 而且"找不到图标就先塞个 emoji"本身就是没做过设计的标志。
                        val tabs = listOf(
                            "通知" to R.drawable.ic_notice,
                            "收藏" to R.drawable.ic_star_outline,
                            "统计" to R.drawable.ic_chart,
                            "设置" to R.drawable.ic_settings,
                        )
                        tabs.forEachIndexed { index, (label, iconRes) ->
                            NavigationBarItem(
                                selected = tab == index,
                                onClick = {
                                    if (tab != index) openSchoolPicker = false
                                    tab = index
                                    sourceFilter = null
                                },
                                icon = {
                                    Icon(
                                        painter = painterResource(iconRes),
                                        contentDescription = null,
                                        modifier = Modifier.size(22.dp),
                                    )
                                },
                                label = { Text(label, style = Type.micro) },
                                colors = NavigationBarItemDefaults.colors(
                                    selectedIconColor = AppColors.accent,
                                    selectedTextColor = AppColors.accent,
                                    indicatorColor = Color.Transparent,
                                    unselectedIconColor = AppColors.muted,
                                    unselectedTextColor = AppColors.muted,
                                ),
                            )
                        }
                        }
                    }
                },
            ) { inner ->
                Column(modifier = Modifier.fillMaxSize().padding(inner)) {
                    AppHeader(
                        title = "校园通知雷达",
                        refreshing = refreshing,
                        dark = dark,
                        // 一次点击立刻重组：改状态 + 落盘各一次
                        onToggleTheme = {
                            val next = !dark
                            darkOverride = next
                            store.themeOverride = next
                        },
                        onRefresh = {
                            scope.launch {
                                refreshing = true
                                // 选过学校就刷新"那所学校"的数据，否则刷新默认数据
                                val file = store.schoolFile
                                val fresh = withContext(Dispatchers.IO) {
                                    if (store.schoolId.isNotEmpty() && file.isNotEmpty()) store.refreshSchool(file) else store.refresh()
                                }
                                refreshing = false
                                if (fresh == null) {
                                    toast = "暂时连不上网络，继续显示本地数据"
                                } else if (store.schoolId.isNotEmpty() && file.isNotEmpty()) {
                                    snapshot = fresh.first
                                    refreshWidgets()
                                    toast = "已更新 ${fresh.first.items.size} 条"
                                } else if (fresh.first.generatedAt > (snapshot?.generatedAt ?: "")) {
                                    snapshot = fresh.first
                                    refreshWidgets()
                                    toast = "已更新 ${fresh.first.items.size} 条"
                                } else {
                                    toast = "已是最新"
                                }
                            }
                        },
                    )

                    when (tab) {
                        0, 1 -> {
                            if (BuildConfig.ENABLE_SELF_UPDATE) {
                                updateVersion?.let { version ->
                                    UpdateBanner(
                                        version = version,
                                        apkUrl = store.apkUrl(),
                                        onDismiss = {
                                            updateVersion = null
                                        },
                                    )
                                }
                            }
                            if (tab == 0 && followedSchools.size > 1) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .horizontalScroll(rememberScrollState())
                                        .padding(horizontal = Space.page, vertical = 4.dp),
                                    horizontalArrangement = Arrangement.spacedBy(Space.s),
                                ) {
                                    FilterChip(text = "全部关注", active = followFilterId == null) {
                                        followFilterId = null
                                        sourceFilter = null
                                    }
                                    followedSchools.forEach { fs ->
                                        FilterChip(text = fs.name, active = followFilterId == fs.id) {
                                            followFilterId = fs.id
                                            sourceFilter = null
                                        }
                                    }
                                }
                            }
                            val activeMulti = tab == 0 && followedSchools.size > 1
                            val listSnapshot = if (activeMulti) (followedSnapshot ?: snapshot) else snapshot
                            val listSchoolId = if (activeMulti) (followFilterId ?: "") else if (tab == 1) "" else schoolId
                            val listUnits = if (activeMulti || tab == 1) emptySet() else units
                            NoticeList(
                                snapshot = listSnapshot,
                                query = query,
                                onQueryChange = { query = it },
                                sourceFilter = sourceFilter,
                                onSourceFilter = { sourceFilter = it },
                                favOnly = tab == 1,
                                read = read,
                                fav = fav,
                                offlineFavs = favSnapshots,
                                schoolId = listSchoolId,
                                schoolName = schoolName.ifBlank { "全部学校" },
                                onPickSchool = {
                                    openSchoolPicker = true
                                    tab = 3
                                    loadSchoolIndex()
                                },
                                units = listUnits,
                                watchKeywords = watchKeywords,
                                muteKeywords = muteKeywords,
                                onOpen = { notice ->
                                    read = (read + notice.id).toMutableSet()
                                    store.saveRead(read)
                                    runCatching {
                                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(notice.url)))
                                    }
                                },
                                onAddCalendar = { notice ->
                                    val intent = buildCalendarIntent(notice)
                                    if (intent == null || runCatching { context.startActivity(intent) }.isFailure) {
                                        toast = "未找到可用的日历应用"
                                    }
                                },
                                onBroadcast = { notice ->
                                    val mgr = context.getSystemService(ClipboardManager::class.java)
                                    val text = formatGroupBroadcast(notice, schoolName.ifBlank { "" })
                                    mgr?.setPrimaryClip(ClipData.newPlainText("班群播报", text))
                                    toast = "已复制班群播报"
                                },
                                onToggleFav = { notice ->
                                    val adding = notice.id !in fav
                                    fav = (if (adding) fav + notice.id else fav - notice.id).toMutableSet()
                                    store.saveFav(fav)
                                    if (adding) {
                                        store.saveFavSnapshot(notice)
                                    } else {
                                        store.removeFavSnapshot(notice.id)
                                    }
                                    favSnapshots = store.favSnapshots()
                                },
                            )
                        }
                        2 -> StatsScreen(snapshot, schoolId, units)
                        else -> SettingsScreen(
                            openSchoolPicker = openSchoolPicker,
                            store = store,
                            snapshot = snapshot,
                            schoolId = schoolId,
                            schoolName = schoolName,
                            units = units,
                            watchKeywords = watchKeywords,
                            muteKeywords = muteKeywords,
                            schoolIndex = schoolIndex,
                            indexLoading = indexLoading,
                            onNeedIndex = { loadSchoolIndex() },
                            onUnitsChange = { forSchoolId, next ->
                                store.saveSchoolUnits(next, forSchoolId)
                                // 改的是待切换学校时不动主页的勾选，确认切换后才生效
                                if (forSchoolId == schoolId) {
                                    units = next
                                    refreshWidgets()
                                }
                            },
                            onSwitchSchool = { school -> switchSchool(school) },
                            followedSchools = followedSchools,
                            onToggleFollow = { school -> toggleFollowSchool(school) },
                            onSaveKeywords = { watch, mute ->
                                watchKeywords = watch
                                muteKeywords = mute
                                store.watchKeywords = watch
                                store.muteKeywords = mute
                                refreshWidgets()
                                toast = "关键词规则已保存"
                            },
                            onApplyProfile = { profile ->
                                store.applyProfile(profile)
                                schoolId = profile.schoolId
                                units = profile.units
                                watchKeywords = profile.watchKeywords
                                muteKeywords = profile.muteKeywords
                                fav = profile.fav.toMutableSet()
                                if (profile.followedSchools.isNotEmpty()) followedSchools = profile.followedSchools
                                darkOverride = profile.themeOverride
                                sourceFilter = null
                                scope.launch {
                                    if (profile.schoolId.isNotEmpty() && profile.schoolFile.isNotEmpty()) {
                                        (store.cachedSchool(profile.schoolFile) ?: store.bundledSchool(profile.schoolFile))
                                            ?.let { snapshot = it }
                                        withContext(Dispatchers.IO) { store.refreshSchool(profile.schoolFile) }
                                            ?.let { snapshot = it.first }
                                    } else {
                                        (store.cached() ?: store.bundled())?.let { snapshot = it }
                                        withContext(Dispatchers.IO) { store.refresh() }
                                            ?.let { snapshot = it.first }
                                    }
                                    refreshWidgets()
                                }
                                toast = "已导入配置"
                            },
                            latestRemoteVersion = latestRemoteVersion,
                            versionChecked = versionChecked,
                            onVersionChecked = { remote ->
                                versionChecked = true
                                if (remote != null) {
                                    latestRemoteVersion = remote
                                    if (compareVersions(remote, store.appVersion()) > 0) updateVersion = remote
                                }
                            },
                            onClearRead = { read = mutableSetOf(); store.saveRead(emptySet()) },
                            onClearFav = {
                                fav = mutableSetOf()
                                store.saveFav(emptySet())
                                store.clearFavSnapshots()
                                favSnapshots = emptyList()
                            },
                            onRefreshData = {
                                scope.launch {
                                    refreshing = true
                                    val file = store.schoolFile
                                    val fresh = withContext(Dispatchers.IO) {
                                        if (store.schoolId.isNotEmpty() && file.isNotEmpty()) store.refreshSchool(file) else store.refresh()
                                    }
                                    refreshing = false
                                    if (fresh != null) {
                                        snapshot = fresh.first
                                        refreshWidgets()
                                        toast = "已更新 ${fresh.first.items.size} 条"
                                    } else {
                                        toast = "暂时连不上网络"
                                    }
                                }
                            },
                            onToast = { toast = it },
                        )
                    }
                }
            }
            toast?.let { msg ->
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
                    Text(
                        text = msg,
                        style = Type.label,
                        color = AppColors.paper,
                        modifier = Modifier
                            .padding(bottom = 96.dp)
                            .clip(Shape.control)
                            .background(AppColors.ink)
                            .padding(horizontal = Space.item, vertical = Space.s),
                    )
                }
            }
        }
    }
}

/**
 * 打开应用就告诉用户有新版本（以前只有进"设置"才看得到，等于没提示）。
 *
 * 不用整块主色铺底：顶部一条主色底的通知带就够显眼，铺满会盖住"这是通知应用"的第一印象。
 */
@Composable
private fun UpdateBanner(version: String, apkUrl: String, onDismiss: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = Space.page, vertical = Space.s)
            .clip(Shape.card)
            .background(AppColors.accentSoft)
            .padding(start = Space.m, end = Space.xs, top = 10.dp, bottom = 10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("发现新版本 v$version，可立即更新", style = Type.label, color = AppColors.accent, modifier = Modifier.weight(1f))
            IconButton(onClick = onDismiss, modifier = Modifier.size(34.dp)) {
                Icon(
                    painter = painterResource(R.drawable.ic_close),
                    contentDescription = "关闭",
                    modifier = Modifier.size(16.dp),
                    tint = AppColors.ink2,
                )
            }
        }
        InAppUpdateRow(version = version, apkUrl = apkUrl, onPrimary = false)
    }
}

/**
 * 应用内更新：下载 → 调起系统安装器。
 *
 * 为什么要有它：以前点"更新"是打开浏览器去 GitHub 下载，用户得自己找安装包再安装，
 * 于是"一次又一次去 GitHub 装"。现在应用自己下载并直接调起安装器。
 * 注意：Android 不允许静默安装，系统还会让用户点一次「安装」，这一步绕不过去。
 */
@Composable
private fun InAppUpdateRow(version: String, apkUrl: String, onPrimary: Boolean = false) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val handler = remember { android.os.Handler(android.os.Looper.getMainLooper()) }
    var busy by remember { mutableStateOf(false) }
    var progress by remember { mutableStateOf(-1) }
    var hint by remember { mutableStateOf<String?>(null) }

    val textColor = if (onPrimary) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface
    val subColor = if (onPrimary) MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.85f) else MaterialTheme.colorScheme.onSurfaceVariant

    Row(verticalAlignment = Alignment.CenterVertically) {
        Button(
            enabled = !busy,
            onClick = {
                scope.launch {
                    busy = true
                    progress = -1
                    hint = "正在下载…"
                    val result = withContext(Dispatchers.IO) {
                        runCatching {
                            // 进度回调来自 IO 线程，切回主线程再写 Compose 状态
                            UpdateInstaller.download(context, apkUrl, version) { pct -> handler.post { progress = pct } }
                        }
                    }
                    busy = false
                    result.fold(
                        onSuccess = { file ->
                            val err = UpdateInstaller.install(context, file)
                            hint = err ?: "已调起系统安装器，点「安装」即可覆盖升级"
                        },
                        onFailure = { e ->
                            hint = (e.message ?: "下载失败") + "。可点右边用浏览器打开下载"
                        },
                    )
                }
            },
        ) {
            Text(
                when {
                    busy && progress >= 0 -> "下载中 $progress%"
                    busy -> "下载中…"
                    else -> "应用内更新"
                },
                style = Type.label,
            )
        }
        Spacer(Modifier.width(Space.s))
        TextButton(onClick = { openUrl(context, apkUrl) }) {
            Text("浏览器打开", style = Type.label, color = if (onPrimary) MaterialTheme.colorScheme.onPrimary else AppColors.accent)
        }
    }
    hint?.let {
        Text(it, style = Type.micro, color = subColor)
    }
}

@Composable
private fun AppHeader(
    title: String,
    refreshing: Boolean,
    dark: Boolean,
    onToggleTheme: () -> Unit,
    onRefresh: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = Space.page, end = Space.xs, top = 10.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, style = Type.title, color = AppColors.ink)
            if (refreshing) Text("正在刷新…", style = Type.micro, color = AppColors.muted)
        }
        IconButton(onClick = onToggleTheme, modifier = Modifier.size(40.dp)) {
            Icon(
                painter = painterResource(if (dark) R.drawable.ic_sun else R.drawable.ic_moon),
                contentDescription = if (dark) "切换到浅色" else "切换到深色",
                modifier = Modifier.size(20.dp),
                tint = AppColors.ink2,
            )
        }
        IconButton(onClick = onRefresh, enabled = !refreshing, modifier = Modifier.size(40.dp)) {
            Icon(
                painter = painterResource(R.drawable.ic_refresh),
                contentDescription = "刷新",
                modifier = Modifier.size(20.dp),
                tint = if (refreshing) AppColors.muted else AppColors.ink2,
            )
        }
    }
}

// ---------------------------------------------------------------- 通知列表

private sealed interface Entry {
    data class Day(val date: String) : Entry
    data class Item(val notice: Notice) : Entry
}

@Composable
private fun NoticeList(
    snapshot: Snapshot?,
    query: String,
    onQueryChange: (String) -> Unit,
    sourceFilter: String?,
    onSourceFilter: (String?) -> Unit,
    favOnly: Boolean,
    read: Set<String>,
    fav: Set<String>,
    offlineFavs: List<Notice> = emptyList(),
    schoolId: String,
    schoolName: String,
    onPickSchool: () -> Unit,
    units: Set<String>,
    watchKeywords: List<String>,
    muteKeywords: List<String>,
    onOpen: (Notice) -> Unit,
    onAddCalendar: (Notice) -> Unit,
    onBroadcast: (Notice) -> Unit,
    onToggleFav: (Notice) -> Unit,
) {
    val baseAll = snapshot?.items ?: emptyList()
    val all = remember(baseAll, favOnly, fav, offlineFavs) {
        if (favOnly) mergeFavoriteNotices(baseAll, fav, offlineFavs) else baseAll
    }
    // 栏目 tab 只显示已勾选学院的来源（上次只修了网页 chips，安卓 tab 漏了）
    val sources = visibleSources(snapshot?.bySource ?: emptyList(), all, schoolId, units)
    val effectiveSourceFilter = sourceFilter?.takeIf { id -> sources.any { it.sourceId == id } }

    // 「按截止」是列表的排序口径，不是来源筛选：来源 tab 说的是"换一页报纸"，
    // 这个说的是"这一页按还剩几天排"。开关状态不落盘——它是临时视角，不是偏好。
    var dueOrder by remember { mutableStateOf(false) }

    // 距截止还有几天（北京自然日）。null = 这条没有截止日。
    fun dueDays(deadline: String?): Int? {
        if (deadline.isNullOrBlank() || deadline.length < 10) return null
        val target = ymdToMidnight(deadline) ?: return null
        val now = Calendar.getInstance(java.util.TimeZone.getTimeZone("Asia/Shanghai"))
        val today = Calendar.getInstance(java.util.TimeZone.getTimeZone("Asia/Shanghai")).apply {
            clear()
            set(now.get(Calendar.YEAR), now.get(Calendar.MONTH), now.get(Calendar.DAY_OF_MONTH))
        }.timeInMillis
        return Math.round((target - today).toDouble() / 86_400_000.0).toInt()
    }

    // 分组头说的是"还剩多久"，不是"哪天发的"。与网页版同一套话术。
    fun dueHead(days: Int): String = when {
        days < 0 -> "刚过期"
        days == 0 -> "今天截止"
        days == 1 -> "明天截止"
        days <= 7 -> "一周内截止"
        else -> "再往后"
    }

    // 过滤规则全在 filterNotices（纯函数，有 JVM 单测钉住"选了学校却没勾学院 = 什么都不显示"）
    val filtered = remember(all, query, effectiveSourceFilter, favOnly, fav, schoolId, units, muteKeywords) {
        filterNotices(all, query, effectiveSourceFilter, favOnly, fav, schoolId, units, if (favOnly) emptyList() else muteKeywords)
    }

    val rows = remember(filtered, dueOrder) {
        val out = mutableListOf<Entry>()
        if (dueOrder) {
            // 只剩"没到期、或刚过期一周内"的，按剩余天数从紧到松
            filtered
                .mapNotNull { n -> dueDays(n.deadline)?.let { d -> n to d } }
                .filter { it.second >= -7 }
                .sortedBy { it.second }
                .groupBy { dueHead(it.second) }
                .forEach { (head, list) ->
                    out += Entry.Day(head)
                    list.forEach { out += Entry.Item(it.first) }
                }
        } else {
            // 未来日期防线（与网页版同一口径）：date 晚于北京时间今天归「日期待核」
            // 排在正常日期组之后，不顶最前；无日期归「发布日期未知」。
            val today = beijingToday()
            sortNoticesByDate(filtered, today)
                .groupBy { dateGroupKey(it.date, today) }
                .forEach { (date, list) ->
                    out += Entry.Day(date)
                    list.forEach { out += Entry.Item(it) }
                }
        }
        out
    }

    Column(modifier = Modifier.fillMaxSize()) {
        TextButton(
            onClick = onPickSchool,
            modifier = Modifier.padding(horizontal = Space.page).semantics { contentDescription = "$schoolName，选择学校" },
            contentPadding = PaddingValues(0.dp),
        ) {
            Text(schoolName, style = Type.title, color = AppColors.ink)
            Spacer(Modifier.width(6.dp))
            Icon(
                painter = painterResource(R.drawable.ic_chevron_right),
                contentDescription = null,
                modifier = Modifier.size(16.dp).rotate(90f),
                tint = AppColors.accent,
            )
        }
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = Space.page, vertical = Space.s),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.s),
        ) {
            OutlinedTextField(
                value = query,
                onValueChange = onQueryChange,
                singleLine = true,
                textStyle = Type.body,
                placeholder = { Text("搜索通知", style = Type.body) },
                leadingIcon = { Icon(painterResource(R.drawable.ic_search), contentDescription = null) },
                modifier = Modifier.weight(1f).semantics { contentDescription = "搜索通知" },
            )
            if (!favOnly) FilterChip(text = "按截止", active = dueOrder) { dueOrder = !dueOrder }
        }

        if (!favOnly) {
            // 来源切换是"换一页报纸"，不是给列表打标签：下划线 tab + 通栏细线，不用药丸
            Column(Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())
                        .padding(start = Space.page, end = Space.page),
                    horizontalArrangement = Arrangement.spacedBy(Space.page),
                ) {
                    NavTab(text = "全部", active = effectiveSourceFilter == null) { onSourceFilter(null) }
                    sources.forEach { s ->
                        NavTab(text = s.sourceName, active = effectiveSourceFilter == s.sourceId) {
                            onSourceFilter(s.sourceId)
                        }
                    }
                }
                Box(Modifier.fillMaxWidth().height(Hairline).background(AppColors.line))
            }
        }

        if (rows.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                val needsUnits = schoolId.isNotEmpty() && units.isEmpty()
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        when {
                            snapshot == null -> "加载中…"
                            needsUnits -> "尚未选择栏目"
                            dueOrder -> "暂无临近截止的通知"
                            favOnly && query.isBlank() -> "暂无收藏"
                            else -> "没有匹配的通知"
                        },
                        style = Type.body,
                        color = AppColors.ink2,
                    )
                    if (needsUnits) TextButton(onClick = onPickSchool) { Text("选择栏目") }
                }
            }
            return
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = Space.page, end = Space.page, top = 2.dp, bottom = Space.group),
            // 条目之间靠横线分隔，不靠留白 + 卡片：留白是卡片时代的呼吸，横线才是列表的分隔
            verticalArrangement = Arrangement.Top,
        ) {
            rows.forEach { row ->
                when (row) {
                    is Entry.Day -> item(key = "day-${row.date}") {
                        Column(Modifier.padding(top = Space.group)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.fillMaxWidth().padding(bottom = 7.dp),
                            ) {
                                Text(
                                    // 按截止视图里 row.date 直接就是"今天截止"这类档位文案
                                    if (dueOrder) row.date else dayLabel(row.date),
                                    style = Type.label,
                                    fontWeight = FontWeight.SemiBold,
                                    color = AppColors.ink,
                                )
                            }
                            Box(Modifier.fillMaxWidth().height(Hairline).background(AppColors.line))
                        }
                    }
                    is Entry.Item -> item(key = row.notice.id) {
                        NoticeRow(
                            notice = row.notice,
                            isRead = row.notice.id in read,
                            isFav = row.notice.id in fav,
                            isWatched = matchesAnyKeyword(row.notice, watchKeywords),
                            onOpen = { onOpen(row.notice) },
                            onAddCalendar = { onAddCalendar(row.notice) },
                            onBroadcast = { onBroadcast(row.notice) },
                            onToggleFav = { onToggleFav(row.notice) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun FilterChip(text: String, active: Boolean, onClick: () -> Unit) {
    // 筛选是"过滤条件"不是"主操作"：选中态用墨色细描边 + 文字加粗，不用整块深色药丸抢走注意力
    Text(
        text = text,
        style = Type.micro.copy(fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal),
        color = if (active) AppColors.ink else AppColors.muted,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = Modifier
            .clip(Shape.control)
            .border(
                Hairline,
                if (active) AppColors.ink else AppColors.line,
                Shape.control,
            )
            .selectable(selected = active, role = Role.Button, onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 6.dp),
    )
}

/**
 * 通知条目 = 时间轴上的行，不是卡片。
 *
 * 改版前每条是圆角卡片 + 描边，一屏 8 条就是 8 个独立"盒子"，读起来像在刷商品列表。
 * 现在左侧一条细线串起当天的条目、条目之间用横线断开、未读用线上的圆点标记，
 * 同一条通知的视觉重量从"一个容器"降到"一行字"。
 */
@Composable
private fun NoticeRow(
    notice: Notice,
    isRead: Boolean,
    isFav: Boolean,
    isWatched: Boolean,
    onOpen: () -> Unit,
    onAddCalendar: () -> Unit,
    onBroadcast: () -> Unit,
    onToggleFav: () -> Unit,
) {
    Column(Modifier.fillMaxWidth()) {
        Row(modifier = Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
            // 轴区：竖线通高，相邻条目首尾相接 → 整列连起来是一条连续的时间轴
            Box(Modifier.width(14.dp).fillMaxHeight()) {
                Box(Modifier.align(Alignment.Center).fillMaxHeight().width(1.dp).background(AppColors.line))
                // 未读 = 实心朱红；已读 = 底色填充 + 细描边的空心点（直接画空心圈会露出里面的竖线）
                val dot = Modifier.align(Alignment.TopCenter).padding(top = 10.dp).size(5.dp)
                if (isRead) {
                    Box(dot.background(AppColors.bg, CircleShape).border(Hairline, AppColors.muted, CircleShape))
                } else {
                    Box(dot.background(AppColors.accent, CircleShape))
                }
            }
            Column(
                modifier = Modifier
                    .weight(1f)
                    .clickable { onOpen() }
                    .padding(start = Space.s, end = Space.xs, top = 7.dp, bottom = 13.dp),
            ) {
                // 来源名 + 右侧截止日角标：一行里"谁发的"和"什么时候截止"是最该同时看到的两个信息
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        notice.sourceName,
                        style = Type.micro,
                        color = AppColors.muted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    dueLabel(notice.deadline)?.let { (text, urgent) ->
                        Spacer(Modifier.width(Space.s))
                        val canCalendar = text != "已过期"
                        Text(
                            text,
                            style = Type.micro,
                            color = if (urgent) AppColors.accent else AppColors.muted,
                            fontWeight = if (urgent) FontWeight.Medium else FontWeight.Normal,
                            textDecoration = if (canCalendar) TextDecoration.Underline else TextDecoration.None,
                            maxLines = 1,
                            modifier = if (canCalendar) {
                                Modifier
                                    .clip(Shape.tag)
                                    .clickable { onAddCalendar() }
                                    .semantics { contentDescription = "$text，加入系统日历" }
                                    .padding(horizontal = 2.dp)
                            } else {
                                Modifier
                            },
                        )
                    }
                }
                Spacer(Modifier.height(4.dp))
                Text(
                    notice.title,
                    style = Type.body,
                    fontWeight = if (isRead) FontWeight.Normal else FontWeight.Medium,
                    color = if (isRead) AppColors.ink2 else AppColors.ink,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
                // 发布与抓到分开标（与网页版一致）：未来日期只说「日期待核」不直写，
                // 24 小时内抓到的标「新抓到」——是新抓到，不是刚发布。
                Spacer(Modifier.height(4.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        noticeDateLine(notice.date, notice.firstSeenAt, beijingToday()),
                        style = Type.micro,
                        color = AppColors.muted,
                        maxLines = 1,
                    )
                    if (isNewlyFetched(notice.firstSeenAt)) TagLabel("新抓到")
                }
                val context = LocalContext.current
                val actionCard = remember(notice.id, notice.deadline, notice.attachments, notice.actionUrl) {
                    extractActionCard(notice)
                }
                if (actionCard != null) {
                    Spacer(Modifier.height(6.dp))
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(Shape.tag)
                            .background(AppColors.sunken)
                            .padding(horizontal = 8.dp, vertical = 5.dp),
                        verticalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        Text(
                            "办事摘要 · ${actionCard.actionType} · ${actionCard.audience}",
                            style = Type.micro.copy(fontWeight = FontWeight.Medium),
                            color = AppColors.ink2,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            actionCard.hint,
                            style = Type.micro,
                            color = AppColors.muted,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        if (notice.attachments.isNotEmpty() || !notice.actionUrl.isNullOrBlank()) {
                            Row(
                                modifier = Modifier.horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                notice.actionUrl?.let { actUrl ->
                                    Text(
                                        "办理入口",
                                        style = Type.micro.copy(fontWeight = FontWeight.Medium),
                                        color = AppColors.accent,
                                        modifier = Modifier
                                            .clip(Shape.tag)
                                            .border(Hairline, AppColors.accent, Shape.tag)
                                            .clickable { openUrl(context, actUrl) }
                                            .padding(horizontal = 6.dp, vertical = 2.dp),
                                    )
                                }
                                notice.attachments.take(3).forEach { att ->
                                    Text(
                                        att.name,
                                        style = Type.micro,
                                        color = AppColors.ink2,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier
                                            .clip(Shape.tag)
                                            .border(Hairline, AppColors.line, Shape.tag)
                                            .clickable { openUrl(context, att.url) }
                                            .padding(horizontal = 6.dp, vertical = 2.dp),
                                    )
                                }
                            }
                        }
                    }
                }
                if (notice.tag != null || isWatched) {
                    Spacer(Modifier.height(7.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (isWatched) WatchTag()
                        notice.tag?.let { tag -> TagLabel(tag) }
                    }
                }
            }
            Column(
                modifier = Modifier.padding(top = 1.dp, end = 2.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                // 收藏用矢量星，不用 ★/☆ 字符：字符星在不同 ROM 里字重和基线都不一样
                IconButton(
                    onClick = onToggleFav,
                    modifier = Modifier.size(32.dp),
                ) {
                    Icon(
                        painter = painterResource(if (isFav) R.drawable.ic_star else R.drawable.ic_star_outline),
                        contentDescription = if (isFav) "取消收藏" else "收藏",
                        modifier = Modifier.size(16.dp),
                        tint = if (isFav) AppColors.accent else AppColors.muted,
                    )
                }
                Text(
                    "转发",
                    style = Type.micro,
                    color = AppColors.muted,
                    modifier = Modifier
                        .clip(Shape.tag)
                        .clickable { onBroadcast() }
                        .semantics { contentDescription = "复制班群播报" }
                        .padding(horizontal = 4.dp, vertical = 2.dp),
                )
            }
        }
        // 行分隔线从内容起点缩进：缩进 14dp 就是轴区宽度，线不穿过时间轴
        Box(Modifier.padding(start = 14.dp).fillMaxWidth().height(Hairline).background(AppColors.line))
    }
}

/** 来源标签用下划线标记选中状态。 */
@Composable
private fun NavTab(text: String, active: Boolean, onClick: () -> Unit) {
    val underline = if (active) AppColors.ink else Color.Transparent
    // 下划线用 drawBehind 画，不用 fillMaxWidth 的 Box：横向滚动的 Row 给子项的宽度约束是无限，
    // fillMaxWidth 遇到无限约束会退化成 0 宽，下划线会静默消失（第一版就是这么没的）。
    Column(
        modifier = Modifier
            .selectable(selected = active, role = Role.Tab, onClick = onClick)
            .padding(top = Space.s)
            .drawBehind {
                if (underline.alpha > 0f) {
                    val h = 2.dp.toPx()
                    drawRect(
                        color = underline,
                        topLeft = Offset(0f, size.height - h),
                        size = Size(size.width, h),
                    )
                }
            },
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            text = text,
            style = Type.label.copy(fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal),
            color = if (active) AppColors.ink else AppColors.muted,
            maxLines = 1,
        )
        Spacer(Modifier.height(Space.s))
    }
}

/** "2026-10-20" → "10 月 20 日 · 周二"。解析失败就原样返回（"日期未知" 这类占位不会崩）。 */
private fun dayLabel(date: String): String = try {
    val day = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.CHINA).parse(date)
    if (day == null) date else java.text.SimpleDateFormat("M 月 d 日 · EEE", java.util.Locale.CHINA).format(day)
} catch (e: Exception) {
    date
}

@Composable
private fun WatchTag() {
    Text(
        text = "关注",
        style = Type.micro.copy(fontWeight = FontWeight.Medium),
        color = AppColors.accent,
        maxLines = 1,
        modifier = Modifier
            .border(Hairline, AppColors.accent.copy(alpha = 0.6f), Shape.tag)
            .padding(horizontal = 6.dp, vertical = 2.dp),
    )
}

/** 标签只描边不铺底色。改版前是 6 个高饱和色块铺满，一屏 8 张卡就有 8 块彩色。 */
@Composable
private fun TagLabel(tag: String) {
    val color = tagColor(tag)
    Text(
        text = tag,
        style = Type.micro.copy(fontWeight = FontWeight.Medium),
        color = color,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = Modifier
            .border(Hairline, color.copy(alpha = 0.5f), Shape.tag)
            .padding(horizontal = 6.dp, vertical = 2.dp),
    )
}

// ---------------------------------------------------------------- 统计

@Composable
private fun StatsScreen(snapshot: Snapshot?, schoolId: String, units: Set<String>) {
    // 统计只算已选学校 + 已勾选学院范围内的，没勾的学院不进任何数字
    val items = scopedNotices(snapshot?.items ?: emptyList(), schoolId, units)
    val scopedSources = visibleSources(snapshot?.bySource ?: emptyList(), snapshot?.items ?: emptyList(), schoolId, units)
    val now = System.currentTimeMillis()
    val dayMs = 86400000L

    val perDay = remember(items) {
        items.groupBy { it.firstSeenAt.take(10) }.mapValues { it.value.size }
    }
    val recent7 = items.count { it.firstSeenAt.isNotEmpty() && parseTime(it.firstSeenAt) >= now - 7 * dayMs }
    val recent30 = items.count { it.firstSeenAt.isNotEmpty() && parseTime(it.firstSeenAt) >= now - 30 * dayMs }
    val busiest = perDay.maxByOrNull { it.value }
    val tags = remember(items) { items.mapNotNull { it.tag }.groupingBy { it }.eachCount().toList().sortedByDescending { it.second } }
    val weekdays = remember(items) {
        val arr = IntArray(7)
        items.forEach { n ->
            if (n.firstSeenAt.isNotEmpty()) {
                val cal = Calendar.getInstance()
                cal.timeInMillis = parseTime(n.firstSeenAt)
                arr[cal.get(Calendar.DAY_OF_WEEK) - 1]++
            }
        }
        arr.toList()
    }
    val trend = remember(items) {
        val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        val days = (13 downTo 0).map { fmt.format(Date(now - it * dayMs)) }
        days.map { d -> d to items.count { it.firstSeenAt.take(10) == d } }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = Space.page, vertical = Space.m),
        verticalArrangement = Arrangement.spacedBy(Space.group),
    ) {
        item {
            // 数字领读：六个关键数字 + 竖线分隔。报纸的数据版从不把数字装进彩色方块
            Column {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    StatBox("${items.size}", "累计归档", Modifier.weight(1f))
                    VDivider()
                    StatBox("$recent7", "最近 7 天", Modifier.weight(1f))
                    VDivider()
                    StatBox("$recent30", "最近 30 天", Modifier.weight(1f))
                }
                Spacer(Modifier.height(Space.m))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    StatBox("${perDay.size}", "有新增的天数", Modifier.weight(1f))
                    VDivider()
                    StatBox(busiest?.let { "${it.value}" } ?: "0", "单日最多", Modifier.weight(1f))
                    VDivider()
                    StatBox("${scopedSources.size}", "覆盖来源", Modifier.weight(1f))
                }
                busiest?.let {
                    Spacer(Modifier.height(Space.s))
                    Text("单日最多是 ${dayLabel(it.key)}，${it.value} 条", style = Type.micro, color = AppColors.muted)
                }
            }
        }
        item {
            SectionTitle("最近 14 天发现量", "朱红为今天")
            BarRow(
                labels = trend.map { it.first.takeLast(2) },
                values = trend.map { it.second },
                highlightIndex = trend.lastIndex,
            )
        }
        item {
            SectionTitle("按来源", "${scopedSources.size} 个")
            BarList(scopedSources.map { src -> src.sourceName to items.count { it.sourceId == src.sourceId } })
        }
        item {
            SectionTitle("按标签", "${tags.size} 类")
            BarList(tags.map { it.first to it.second }, tagColored = true)
        }
        item {
            val names = listOf("日", "一", "二", "三", "四", "五", "六")
            // 今天落在星期轴的哪一格：与 weekdays 的 Calendar.DAY_OF_WEEK - 1 同一套下标
            val todayIdx = remember { Calendar.getInstance().get(Calendar.DAY_OF_WEEK) - 1 }
            SectionTitle("星期分布", "今天是周${names[todayIdx]}")
            BarRow(labels = names, values = weekdays, highlightIndex = todayIdx)
        }
    }
}

private fun parseTime(iso: String): Long = try {
    // 形如 2026-09-28T12:00:00.000Z
    val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    fmt.timeZone = java.util.TimeZone.getTimeZone("UTC")
    fmt.parse(iso)?.time ?: 0L
} catch (e: Exception) {
    0L
}

/** 把 YYYY-MM-DD 换成北京时间当天 0 点的时间戳；解析不了返回 null。 */
private fun ymdToMidnight(ymd: String): Long? = try {
    val cal = Calendar.getInstance(java.util.TimeZone.getTimeZone("Asia/Shanghai"))
    cal.clear()
    cal.set(ymd.substring(0, 4).toInt(), ymd.substring(5, 7).toInt() - 1, ymd.substring(8, 10).toInt())
    cal.timeInMillis
} catch (e: Exception) {
    null
}

/**
 * 截止日 → 右侧角标。口径与网页端 dueBadge 一致：
 * 两个月以外的不提，过期超过一周的也不再提（归档里那些早过期的通知不该继续吓人）。
 */
private fun dueLabel(deadline: String?): Pair<String, Boolean>? {
    if (deadline.isNullOrBlank() || deadline.length < 10) return null
    val target = ymdToMidnight(deadline) ?: return null
    val now = Calendar.getInstance(java.util.TimeZone.getTimeZone("Asia/Shanghai"))
    val today = Calendar.getInstance(java.util.TimeZone.getTimeZone("Asia/Shanghai")).apply {
        clear()
        set(now.get(Calendar.YEAR), now.get(Calendar.MONTH), now.get(Calendar.DAY_OF_MONTH))
    }.timeInMillis
    val days = Math.round((target - today).toDouble() / 86_400_000.0).toInt()
    return when {
        days > 60 -> null
        days < -7 -> null
        days < 0 -> "已过期" to false
        days == 0 -> "今天截止" to true
        days == 1 -> "明天截止" to true
        else -> "剩 $days 天" to (days <= 7)
    }
}

/** 栏目名 + 通栏细线：统计页的骨架，比卡片更像"报刊的一个版块"。 */
@Composable
private fun SectionTitle(title: String, note: String? = null) {
    Column(Modifier.fillMaxWidth().padding(bottom = Space.m)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(title, style = Type.label, fontWeight = FontWeight.SemiBold, color = AppColors.ink)
            Spacer(Modifier.weight(1f))
            if (note != null) Text(note, style = Type.micro, color = AppColors.muted, maxLines = 1)
        }
        Spacer(Modifier.height(6.dp))
        Box(Modifier.fillMaxWidth().height(Hairline).background(AppColors.line))
    }
}

/** 数字之间的竖线：代替色块分隔 */
@Composable
private fun VDivider() {
    Box(Modifier.padding(horizontal = Space.m).width(Hairline).height(32.dp).background(AppColors.line))
}

@Composable
private fun StatBox(value: String, label: String, modifier: Modifier = Modifier) {
    // 数字给到 display 级、说明压到 micro：读统计页时最先要的是数字本身
    Column(modifier = modifier) {
        Text(
            value,
            style = Type.display,
            color = AppColors.ink,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(label, style = Type.micro, color = AppColors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun BarRow(labels: List<String>, values: List<Int>, highlightIndex: Int? = null) {
    val max = (values.maxOrNull() ?: 1).coerceAtLeast(1)
    Column {
        Row(
            modifier = Modifier.fillMaxWidth().height(64.dp),
            verticalAlignment = Alignment.Bottom,
            horizontalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            labels.forEachIndexed { i, _ ->
                val v = values.getOrElse(i) { 0 }
                val mark = highlightIndex == i
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .height((64f * v / max).coerceAtLeast(if (v > 0) 2f else 0f).dp)
                        // 直角、墨色：圆角柱状图是"仪表盘"，直角柱状图是"统计表"
                        .background(if (mark) AppColors.accent else AppColors.ink2.copy(alpha = 0.7f)),
                )
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(AppColors.line))
        Spacer(Modifier.height(5.dp))
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(3.dp)) {
            labels.forEachIndexed { i, label ->
                Text(
                    label,
                    style = Type.micro,
                    color = if (highlightIndex == i) AppColors.accent else AppColors.muted,
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

@Composable
private fun BarList(rows: List<Pair<String, Int>>, tagColored: Boolean = false) {
    if (rows.isEmpty()) {
        Text("还没有数据", style = Type.micro, color = AppColors.muted)
        return
    }
    val max = (rows.maxOfOrNull { it.second } ?: 1).coerceAtLeast(1)
    Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
        rows.forEach { (name, count) ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    name,
                    style = Type.micro,
                    color = AppColors.ink2,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.width(92.dp),
                )
                Spacer(Modifier.width(Space.s))
                // 底槽压到极淡：它是参照刻度，不是进度条的"未完成部分"
                Box(
                    modifier = Modifier.weight(1f).height(3.dp).background(AppColors.line.copy(alpha = 0.45f)),
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth(count.toFloat() / max)
                            .height(3.dp)
                            .background(if (tagColored) tagColor(name) else AppColors.ink2.copy(alpha = 0.75f)),
                    )
                }
                Spacer(Modifier.width(Space.s))
                Text(
                    "$count",
                    style = Type.micro,
                    color = AppColors.muted,
                    textAlign = TextAlign.End,
                    modifier = Modifier.width(34.dp),
                )
            }
        }
    }
}

// ---------------------------------------------------------------- 设置

/** 用系统浏览器打开链接（应用内不做 WebView，避免额外的权限与风险） */
private fun openUrl(context: android.content.Context, url: String) {
    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
}

/**
 * 设置页的一"节"：栏目名（小字、拉开字距）+ 通栏细线 + 内容。
 * 不加卡片外框 —— 设置页是"书的目录页"，四块浮起的白卡是最典型的模板味。
 */
@Composable
private fun SettingsSection(
    title: String,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxWidth()) {
        Text(
            title,
            style = Type.micro.copy(fontWeight = FontWeight.Medium, letterSpacing = 0.06.em),
            color = AppColors.muted,
        )
        Spacer(Modifier.height(6.dp))
        Box(Modifier.fillMaxWidth().height(Hairline).background(AppColors.line))
        Spacer(Modifier.height(Space.s))
        content()
    }
}

/** 主操作：细墨框 + 墨字。实心色块留给"整个界面只能有一个"的动作。 */
@Composable
private fun ActionButton(
    text: String,
    enabled: Boolean = true,
    primary: Boolean = false,
    onClick: () -> Unit,
) {
    Text(
        text,
        style = Type.label.copy(fontWeight = if (primary) FontWeight.SemiBold else FontWeight.Normal),
        color = if (!enabled) AppColors.muted else if (primary) AppColors.ink else AppColors.ink2,
        modifier = Modifier
            .clip(Shape.control)
            .border(Hairline, if (primary) AppColors.ink else AppColors.line, Shape.control)
            .clickable(enabled = enabled) { onClick() }
            .padding(horizontal = 14.dp, vertical = 7.dp),
    )
}

/** 次操作：文字 + 下划线。纸上的链接就是这样，没有按钮壳。
 *  注意：这里不能用 Box(fillMaxWidth) 画下划线 —— 在 Row 里它会吃掉全部剩余宽度，
 *  把后面的兄弟挤到屏幕外（真机上"清除收藏"整个消失）。用 TextDecoration 最稳。 */
@Composable
private fun TextLink(text: String, onClick: () -> Unit) {
    Text(
        text,
        style = Type.label,
        color = AppColors.ink2,
        textDecoration = TextDecoration.Underline,
        modifier = Modifier
            .clip(Shape.control)
            .clickable { onClick() }
            .padding(vertical = 7.dp, horizontal = 2.dp),
    )
}

// ---------------------------------------------------------------- 学校 / 学院选择

/**
 * 学院 chips 的换行排版：按估算宽度贪心分行。
 * 刻意不用 FlowRow（实验 API）：这里数据量很小、估算够用，少一个编译期风险点。
 */
private fun unitRows(units: List<SchoolUnit>, maxWidth: Int = 300): List<List<SchoolUnit>> {
    val rows = mutableListOf<MutableList<SchoolUnit>>()
    var width = 0
    for (u in units) {
        // 中文按 13dp/字估宽，再加左右内边距。
        val w = 30 + u.name.length * 13
        if (rows.isEmpty() || (width > 0 && width + w > maxWidth)) {
            rows.add(mutableListOf())
            width = 0
        }
        rows.last().add(u)
        width += w + 6
    }
    return rows
}

/** 目录左列展示校名和所在地，右列标出尚不能订阅的状态。 */
@Composable
private fun SchoolOptionRow(
    school: SchoolInfo,
    isSelected: Boolean,
    isFollowed: Boolean,
    onToggleFollow: (() -> Unit)?,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(if (isSelected) AppColors.sunken else Color.Transparent)
            .selectable(selected = isSelected, role = Role.Button, onClick = onClick)
            .padding(horizontal = 6.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // 选中用朱红竖线，不用整块圆角底 —— 目录里"点了哪个"应该像划了一道记号
        Box(Modifier.width(2.dp).height(30.dp).background(if (isSelected) AppColors.accent else Color.Transparent))
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f)) {
            Text(
                school.name,
                style = Type.label.copy(fontWeight = FontWeight.SemiBold),
                color = AppColors.ink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (school.where.isNotEmpty()) Text(school.where, style = Type.micro, color = AppColors.muted)
        }
        Spacer(Modifier.width(6.dp))
        val badge = when {
            school.active && school.total > 0 -> "${school.total} 条"
            school.active -> "采集中"
            school.trial -> "试运行"
            else -> "待接入"
        }
        Text(badge, style = Type.micro, color = AppColors.muted)
        if (school.active && onToggleFollow != null) {
            Spacer(Modifier.width(8.dp))
            Text(
                if (isFollowed) "已关注" else "+ 关注",
                style = Type.micro.copy(fontWeight = if (isFollowed) FontWeight.Medium else FontWeight.Normal),
                color = if (isFollowed) AppColors.accent else AppColors.ink2,
                modifier = Modifier
                    .clip(Shape.tag)
                    .border(Hairline, if (isFollowed) AppColors.accent else AppColors.line, Shape.tag)
                    .clickable { onToggleFollow() }
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            )
        }
    }
}

/**
 * 设置里的「学校 / 学院」卡片，与网页端设置里那一套流程一致：
 *   搜索学校 → 选一所（pending）→ 勾选学院（可多选，默认全不选）→ 确认切换（弹窗二次确认）。
 *
 * 目录与该校数据都由上层取（onNeedIndex / onSwitchSchool），这里只管界面自己的临时状态
 * （是否展开、搜索词、待确认学校）；偏好改动立刻上抛保存，切走应用也不丢。
 */
@Composable
private fun SchoolPickerCard(
    initiallyOpen: Boolean,
    schoolId: String,
    schoolName: String,
    units: Set<String>,
    unitsForSchool: (String) -> Set<String>,
    schoolIndex: List<SchoolInfo>?,
    indexLoading: Boolean,
    onNeedIndex: () -> Unit,
    onUnitsChange: (String, Set<String>) -> Unit,
    onSwitchSchool: (SchoolInfo) -> Unit,
    followedSchools: List<FollowedSchool> = emptyList(),
    onToggleFollow: (SchoolInfo) -> Unit = {},
) {
    var open by remember { mutableStateOf(initiallyOpen) }
    var query by remember { mutableStateOf("") }
    // 点目录里的学校只是"预备选定"，勾完学院再确认切换（与网页端一致）
    var pending by remember { mutableStateOf<SchoolInfo?>(null) }
    var asking by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<String?>(null) }
    // 点了"还没接入"的学校时，给一条"申请接入"的直达 issue（校名预填）
    var requestFor by remember { mutableStateOf<SchoolInfo?>(null) }
    val context = LocalContext.current

    // 学院面板优先跟着"待确认的学校"；没有待确认的就跟着当前学校（老用户也能补勾学院）
    val viewing = pending ?: schoolIndex?.firstOrNull { it.id == schoolId }
    // 面板里勾的是"正在看的这所学校"的学院，按校存取，不串到当前学校头上
    var picked by remember(viewing?.id) {
        mutableStateOf(viewing?.let { unitsForSchool(it.id) } ?: units)
    }

    SettingsSection("学校 / 学院") {
        // 展开选校面板时高度会突变上百 dp，animateContentSize 让它是"掀开"而不是"跳一下"
        Column(Modifier.animateContentSize(animationSpec = tween(180))) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(schoolName.ifBlank { "全部学校" }, style = Type.body, color = AppColors.ink, modifier = Modifier.weight(1f))
                ActionButton(if (open) "收起" else "选择学校") {
                    open = !open
                    if (open) onNeedIndex()
                }
            }

            if (open) {
                Spacer(Modifier.height(Space.m))
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it; pending = null; requestFor = null; note = null },
                    singleLine = true,
                    placeholder = { Text("校名 / 省份 / 城市", style = Type.label) },
                    modifier = Modifier.fillMaxWidth().semantics { contentDescription = "搜索学校" },
                )
                val ready = pending
                if (ready != null) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(ready.name, style = Type.body, color = AppColors.ink, modifier = Modifier.weight(1f))
                        TextButton(onClick = { pending = null }) { Text("重选") }
                    }
                }
                viewing?.let { s ->
                    if (s.units.isNotEmpty()) {
                        Spacer(Modifier.height(Space.m))
                        Text(
                            "选择栏目",
                            style = Type.label.copy(fontWeight = FontWeight.SemiBold),
                            color = AppColors.ink,
                        )
                        Spacer(Modifier.height(8.dp))
                        unitRows(s.units).forEach { row ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(bottom = 6.dp),
                            ) {
                                row.forEach { u ->
                                    FilterChip(
                                        text = u.name,
                                        active = u.name in picked,
                                        onClick = {
                                            val next = if (u.name in picked) picked - u.name else picked + u.name
                                            picked = next
                                            onUnitsChange(s.id, next)
                                        },
                                    )
                                    Spacer(Modifier.width(6.dp))
                                }
                            }
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            TextLink("全选") {
                                val next = s.units.map { it.name }.toSet()
                                picked = next
                                onUnitsChange(s.id, next)
                            }
                            Spacer(Modifier.width(Space.m))
                            TextLink("全不选") {
                                picked = emptySet()
                                onUnitsChange(s.id, emptySet())
                            }
                        }
                    }
                }
                if (ready != null) {
                    Spacer(Modifier.height(Space.s))
                    ActionButton("确认切换", primary = true) { asking = true }
                }
                Spacer(Modifier.height(6.dp))

                val list = schoolIndex
                if (list == null) {
                    Text(
                        if (indexLoading) "正在加载学校目录…" else "无法加载学校目录",
                        style = Type.label,
                        color = AppColors.muted,
                    )
                } else if (ready == null) {
                    val matched = searchSchools(list, query, limit = Int.MAX_VALUE)
                    val activeCount = list.count { it.active }
                    val withDataCount = list.count { it.active && it.total > 0 }
                    if (matched.size > 40) Text(
                        if (query.isBlank()) "显示前 40 所，已接入 $activeCount 所（有数据 $withDataCount 所）"
                        else "显示前 40 所，共命中 ${matched.size} 所（已接入 $activeCount 所，有数据 $withDataCount 所）",
                        style = Type.micro,
                        color = AppColors.muted,
                    )
                    val hit = matched.take(40)
                    if (hit.isEmpty()) {
                        Text(
                            "没有匹配的学校",
                            style = Type.label,
                            color = AppColors.muted,
                        )
                    }
                    hit.forEach { s ->
                        SchoolOptionRow(
                            school = s,
                            isSelected = s.id == schoolId,
                            isFollowed = followedSchools.any { it.id == s.id },
                            onToggleFollow = if (s.active && s.file != null) ({ onToggleFollow(s) }) else null,
                            onClick = {
                                if (s.active) {
                                    pending = s
                                    requestFor = null
                                    note = null
                                } else {
                                    // 待接入的必须说清楚为什么不能选，否则用户以为应用坏了
                                    pending = null
                                    requestFor = s.takeUnless { it.trial }
                                    note = if (s.trial) "${s.name}正在试运行，暂未开放订阅。" else "${s.name}待接入。"
                                }
                            },
                        )
                    }
                }

                note?.let {
                    Spacer(Modifier.height(6.dp))
                    Text(it, style = Type.micro, color = AppColors.muted)
                }

                // 还没接入的学校：让需求一键变成 issue（校名已预填），别让用户干看着
                requestFor?.let { s ->
                    Spacer(Modifier.height(4.dp))
                    TextLink("申请接入") { openUrl(context, requestIssueUrl(s.name)) }
                }


            }
        }
    }

    // 二次确认：切换会立刻换掉整个列表，不能点一下就当切了
    val target = pending
    if (asking && target != null) {
        AlertDialog(
            onDismissRequest = { asking = false },
            title = { Text("切换到「${target.name}」？", style = Type.body, fontWeight = FontWeight.SemiBold, color = AppColors.ink) },
            text = {
                val hint = if (picked.isEmpty()) "切换后可在设置中勾选关注的学院。" else "确定切换为该学校的通知吗？"
                Text(hint, style = Type.label, color = AppColors.ink2)
            },
            confirmButton = {
                TextButton(onClick = {
                    asking = false
                    onSwitchSchool(target)
                    pending = null
                    requestFor = null
                    note = null
                    open = false
                    query = ""
                }) { Text("确认切换") }
            },
            dismissButton = {
                TextButton(onClick = { asking = false }) { Text("取消") }
            },
        )
    }
}

private fun formatBeijingTime(iso: String?): String {
    val ms = iso?.let(::parseTime)?.takeIf { it > 0 } ?: return ""
    val fmt = SimpleDateFormat("MM-dd HH:mm", Locale.US).apply {
        timeZone = java.util.TimeZone.getTimeZone("Asia/Shanghai")
    }
    return fmt.format(Date(ms))
}

@Composable
private fun SettingsScreen(
    openSchoolPicker: Boolean,
    store: Store,
    snapshot: Snapshot?,
    schoolId: String,
    schoolName: String,
    units: Set<String>,
    watchKeywords: List<String>,
    muteKeywords: List<String>,
    schoolIndex: List<SchoolInfo>?,
    indexLoading: Boolean,
    onNeedIndex: () -> Unit,
    onUnitsChange: (String, Set<String>) -> Unit,
    onSwitchSchool: (SchoolInfo) -> Unit,
    followedSchools: List<FollowedSchool> = emptyList(),
    onToggleFollow: (SchoolInfo) -> Unit = {},
    onSaveKeywords: (List<String>, List<String>) -> Unit,
    onApplyProfile: (UserProfile) -> Unit,
    latestRemoteVersion: String?,
    versionChecked: Boolean,
    onVersionChecked: (String?) -> Unit,
    onClearRead: () -> Unit,
    onClearFav: () -> Unit,
    onRefreshData: () -> Unit,
    onToast: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    var remoteVersion by remember(latestRemoteVersion) { mutableStateOf(latestRemoteVersion) }
    var manualFailed by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var editingKeywords by remember { mutableStateOf(false) }
    var watchDraft by remember(watchKeywords) { mutableStateOf(formatKeywords(watchKeywords)) }
    var muteDraft by remember(muteKeywords) { mutableStateOf(formatKeywords(muteKeywords)) }
    var importingProfile by remember { mutableStateOf(false) }
    var profileDraft by remember { mutableStateOf("") }
    var profileError by remember { mutableStateOf<String?>(null) }

    val canNotify = NoticeNotify.canPost(context)
    val batteryOk = NoticeNotify.isBatteryOptimizationIgnored(context)

    fun copyText(label: String, text: String) {
        val mgr = context.getSystemService(ClipboardManager::class.java)
        mgr?.setPrimaryClip(ClipData.newPlainText(label, text))
    }

    LaunchedEffect(versionChecked) {
        if (!versionChecked && !busy) {
            busy = true
            val remote = withContext(Dispatchers.IO) { store.remoteVersion() }
            busy = false
            if (remote != null) remoteVersion = remote
            onVersionChecked(remote)
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = Space.page, vertical = Space.m),
        verticalArrangement = Arrangement.spacedBy(Space.group),
    ) {
        // 学校 / 学院（选校功能；放在最前面，因为"看哪所学校"决定了下面一切）
        item {
            SchoolPickerCard(
                initiallyOpen = openSchoolPicker,
                schoolId = schoolId,
                schoolName = schoolName,
                units = units,
                unitsForSchool = { id -> store.schoolUnits(id) },
                schoolIndex = schoolIndex,
                indexLoading = indexLoading,
                onNeedIndex = onNeedIndex,
                onUnitsChange = onUnitsChange,
                onSwitchSchool = onSwitchSchool,
                followedSchools = followedSchools,
                onToggleFollow = onToggleFollow,
            )
        }

        // 按需提醒引导：通知权限和后台电池白名单都已就绪时完全隐藏
        if (!canNotify || !batteryOk) {
            item {
                SettingsSection("后台提醒") {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (!canNotify) {
                            TextLink("开启通知权限") { NoticeNotify.openNotificationSettings(context) }
                            if (!batteryOk) Spacer(Modifier.width(Space.m))
                        }
                        if (!batteryOk) {
                            TextLink("允许后台运行") { NoticeNotify.openBatteryOptimizationSettings(context) }
                        }
                    }
                }
            }
        }

        // 关键词过滤
        item {
            SettingsSection("关键词过滤") {
                val summary = if (watchKeywords.isEmpty() && muteKeywords.isEmpty()) {
                    "未设置关注词或静音词"
                } else {
                    "关注 ${watchKeywords.size} 个 · 静音 ${muteKeywords.size} 个"
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(summary, style = Type.body, color = AppColors.ink, modifier = Modifier.weight(1f))
                    ActionButton("设置") {
                        watchDraft = formatKeywords(watchKeywords)
                        muteDraft = formatKeywords(muteKeywords)
                        editingKeywords = true
                    }
                }
            }
        }

        // 应用更新（fdroid 变体交由应用商店负责分发与更新）
        item {
            if (BuildConfig.ENABLE_SELF_UPDATE) {
                SettingsSection("应用更新") {
                    val appVer = store.appVersion()
                    val remote = remoteVersion
                    val newVersion = remote?.takeIf { compareVersions(it, appVer) > 0 }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("当前版本 v$appVer", style = Type.body, color = AppColors.ink)
                            val statusText = when {
                                busy -> "正在检查更新…"
                                newVersion != null -> "发现新版本 v$newVersion"
                                remote != null -> "当前已是最新版本"
                                manualFailed -> "连不上版本服务器"
                                else -> ""
                            }
                            if (statusText.isNotEmpty()) {
                                Text(
                                    statusText,
                                    style = Type.micro,
                                    color = if (newVersion != null) AppColors.accent else AppColors.muted,
                                )
                            }
                        }
                        ActionButton("检查更新", enabled = !busy) {
                            scope.launch {
                                busy = true
                                manualFailed = false
                                val next = withContext(Dispatchers.IO) { store.remoteVersion() }
                                busy = false
                                if (next != null) remoteVersion = next else manualFailed = true
                                onVersionChecked(next)
                            }
                        }
                    }
                    if (newVersion != null) {
                        Spacer(Modifier.height(Space.m))
                        InAppUpdateRow(version = newVersion, apkUrl = store.apkUrl())
                    }
                }
            } else {
                SettingsSection("版本信息") {
                    val appVer = store.appVersion()
                    Text("当前版本 v$appVer", style = Type.body, color = AppColors.ink)
                    Spacer(Modifier.height(4.dp))
                    Text("由应用商店（F-Droid）负责版本更新", style = Type.micro, color = AppColors.muted)
                }
            }
        }

        // 数据
        item {
            SettingsSection("通知数据") {
                val updatedAt = formatBeijingTime(snapshot?.generatedAt)
                Row(verticalAlignment = Alignment.Bottom) {
                    Text("${snapshot?.items?.size ?: 0}", style = Type.display, color = AppColors.ink)
                    Spacer(Modifier.width(6.dp))
                    Text(
                        if (updatedAt.isNotEmpty()) "条 · 更新于 $updatedAt" else "条",
                        style = Type.micro,
                        color = AppColors.muted,
                        modifier = Modifier.padding(bottom = 6.dp),
                    )
                }
                if (snapshot?.generatedAt?.let { stamp ->
                        val at = parseTime(stamp)
                        at > 0 && System.currentTimeMillis() - at > 6 * 60 * 60 * 1000L
                    } == true
                ) {
                    Spacer(Modifier.height(4.dp))
                    Text("数据较久未更新，可点击立即刷新", style = Type.label, color = AppColors.accent)
                }
                Spacer(Modifier.height(Space.m))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    ActionButton("立即刷新", enabled = !busy, primary = true) { onRefreshData() }
                    Spacer(Modifier.width(Space.m))
                    TextLink("清除已读") { onClearRead() }
                    Spacer(Modifier.width(Space.m))
                    TextLink("清除收藏") { onClearFav() }
                }
                Spacer(Modifier.height(6.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextLink("复制 RSS") {
                        copyText("RSS 订阅链接", store.rssFeedUrl(schoolId))
                        onToast("已复制 RSS 订阅链接")
                    }
                    Spacer(Modifier.width(Space.m))
                    TextLink("订阅日历") {
                        copyText("DDL 日历订阅链接", store.calendarFeedUrl(schoolId))
                        onToast("已复制日历订阅链接")
                    }
                    Spacer(Modifier.width(Space.m))
                    TextLink("导出配置") {
                        copyText("校园通知雷达配置", store.exportProfile())
                        onToast("配置已复制到剪贴板")
                    }
                    Spacer(Modifier.width(Space.m))
                    TextLink("导入配置") {
                        profileDraft = ""
                        profileError = null
                        importingProfile = true
                    }
                }
            }
        }

        // 关于
        item {
            SettingsSection("关于") {
                Text(
                    "通知来自高校官网，请以官网原文为准。",
                    style = Type.micro,
                    color = AppColors.muted,
                    lineHeight = 18.sp,
                )
                Spacer(Modifier.height(6.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextLink("开源仓库") { openUrl(context, "https://github.com/$REPO_SLUG") }
                    Spacer(Modifier.width(Space.m))
                    TextLink("反馈问题") { openUrl(context, "https://github.com/$REPO_SLUG/issues") }
                }
            }
        }
    }

    if (editingKeywords) {
        AlertDialog(
            onDismissRequest = { editingKeywords = false },
            title = { Text("关键词过滤", style = Type.body, fontWeight = FontWeight.SemiBold, color = AppColors.ink) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
                    OutlinedTextField(
                        value = watchDraft,
                        onValueChange = { watchDraft = it },
                        label = { Text("关注词（逗号分隔，高亮并优先提醒）", style = Type.micro) },
                        singleLine = false,
                        maxLines = 3,
                    )
                    OutlinedTextField(
                        value = muteDraft,
                        onValueChange = { muteDraft = it },
                        label = { Text("静音词（逗号分隔，从列表与提醒隐藏）", style = Type.micro) },
                        singleLine = false,
                        maxLines = 3,
                    )
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    editingKeywords = false
                    onSaveKeywords(parseKeywords(watchDraft), parseKeywords(muteDraft))
                }) { Text("保存") }
            },
            dismissButton = {
                TextButton(onClick = { editingKeywords = false }) { Text("取消") }
            },
        )
    }

    if (importingProfile) {
        AlertDialog(
            onDismissRequest = { importingProfile = false },
            title = { Text("导入配置", style = Type.body, fontWeight = FontWeight.SemiBold, color = AppColors.ink) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
                    OutlinedTextField(
                        value = profileDraft,
                        onValueChange = { profileDraft = it; profileError = null },
                        label = { Text("粘贴导出的配置 JSON", style = Type.micro) },
                        singleLine = false,
                        maxLines = 6,
                    )
                    profileError?.let { err ->
                        Text(err, style = Type.micro, color = AppColors.accent)
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val res = importProfileJson(profileDraft)
                    res.fold(
                        onSuccess = { p ->
                            importingProfile = false
                            onApplyProfile(p)
                        },
                        onFailure = { e ->
                            profileError = e.message ?: "配置格式无效"
                        },
                    )
                }) { Text("导入") }
            },
            dismissButton = {
                TextButton(onClick = { importingProfile = false }) { Text("取消") }
            },
        )
    }
}
