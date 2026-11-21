package io.github.yangyin734.noticeradar

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.util.Log
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts

/**
 * 纯原生（Kotlin + Compose）入口。
 *
 * 和之前 WebView 版本的区别：
 *   - 界面是原生 Compose 组件，不再是网页
 *   - enableEdgeToEdge() + Scaffold/NavigationBar 处理系统栏内边距，
 *     加上 themes.xml 里把窗口底色设成应用底色 —— 不会再有底部白条
 *   - 应用内不出现"安装到手机"的引导（那只对网页版访客有意义）
 */
class MainActivity : ComponentActivity() {
    private val updateRequests = mutableIntStateOf(0)
    private val notificationAvailable = mutableStateOf(false)
    private var lastNotificationAccess: Boolean? = null
    private lateinit var store: Store
    private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        Log.i(NoticeNotify.LOG_TAG, if (granted) "NOTIFICATION_PERMISSION_GRANTED" else "NOTIFICATION_PERMISSION_DENIED")
        refreshNotificationAccess()
    }

    private fun handleUpdateIntent(intent: Intent) {
        if (intent.action == NoticeNotify.ACTION_OPEN_UPDATE) {
            intent.action = null
            updateRequests.intValue++
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleUpdateIntent(intent)
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        store = Store(applicationContext)
        store.notificationSubscription()
        NoticeNotify.ensureChannel(this)
        handleUpdateIntent(intent)
        setContent { NoticeRadarApp(store, updateRequests.intValue, notificationAvailable.value) }
    }

    override fun onStart() {
        super.onStart()
        NoticeNotify.ensureBackgroundWork(applicationContext)
    }

    override fun onResume() {
        super.onResume()
        refreshNotificationAccess()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (!hasFocus || !::store.isInitialized) return
        val granted = Build.VERSION.SDK_INT < 33 ||
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        if (shouldRequestNotificationPermission(Build.VERSION.SDK_INT, granted, store.hasRequestedNotificationPermission())) {
            store.recordNotificationPermissionRequest()
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private fun refreshNotificationAccess() {
        val available = NoticeNotify.canPost(this)
        notificationAvailable.value = available
        if (available && lastNotificationAccess != true) {
            Log.i(NoticeNotify.LOG_TAG, "NOTIFICATION_ACCESS_AVAILABLE")
            NoticeNotify.checkNow(applicationContext)
        }
        lastNotificationAccess = available
    }
}
