package io.github.yangyin734.noticeradar

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.widget.RemoteViews

class DeadlineWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        updateWidgets(context, appWidgetManager, appWidgetIds)
    }

    companion object {
        fun refreshAll(ctx: Context) {
            val mgr = AppWidgetManager.getInstance(ctx) ?: return
            val ids = mgr.getAppWidgetIds(ComponentName(ctx, DeadlineWidgetProvider::class.java))
            if (ids.isEmpty()) return
            updateWidgets(ctx, mgr, ids)
        }

        private fun updateWidgets(ctx: Context, mgr: AppWidgetManager, appWidgetIds: IntArray) {
            val store = Store(ctx)
            val schoolId = store.schoolId
            val schoolFile = store.schoolFile
            val followed = store.followedSchools().filter { it.id != schoolId }
            val primarySnap = if (schoolId.isNotEmpty() && schoolFile.isNotEmpty()) {
                store.cachedSchool(schoolFile) ?: store.bundledSchool(schoolFile)
            } else {
                store.cached() ?: store.bundled()
            }
            val extraSnaps = followed.mapNotNull { f ->
                val snap = store.cachedSchool(f.file) ?: store.bundledSchool(f.file)
                if (snap != null) f.id to snap else null
            }
            val mergedItems = if (extraSnaps.isEmpty()) {
                primarySnap?.items.orEmpty()
            } else {
                val allSnaps = buildList {
                    if (primarySnap != null) add(schoolId to primarySnap)
                    addAll(extraSnaps)
                }
                mergeFollowedSnapshots(allSnaps)?.items.orEmpty()
            }
            val schoolName = if (schoolId.isNotEmpty()) {
                store.bundledSchoolIndex().firstOrNull { it.id == schoolId }?.name ?: schoolId
            } else {
                "全部学校"
            }
            val widgetTitle = if (followed.isNotEmpty()) {
                val count = followed.size + if (schoolId.isNotEmpty()) 1 else 0
                "校园通知雷达 · $schoolName 等 $count 校"
            } else {
                "校园通知雷达 · $schoolName"
            }
            val rows = selectWidgetNotices(
                items = mergedItems,
                schoolId = schoolId,
                units = store.schoolUnits(),
                muteKeywords = store.muteKeywords,
                todayYmd = beijingTodayYmd(),
                maxCount = 3,
                followedSchoolIds = followed.map { it.id }.toSet(),
            )

            val launchIntent = Intent(ctx, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val openAppPending = PendingIntent.getActivity(
                ctx,
                3500,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )

            val slotIds = listOf(
                Triple(R.id.widget_row_1, R.id.widget_row_1_title, R.id.widget_row_1_badge),
                Triple(R.id.widget_row_2, R.id.widget_row_2_title, R.id.widget_row_2_badge),
                Triple(R.id.widget_row_3, R.id.widget_row_3_title, R.id.widget_row_3_badge),
            )

            for (appWidgetId in appWidgetIds) {
                val views = RemoteViews(ctx.packageName, R.layout.widget_deadlines)
                views.setTextViewText(R.id.widget_title, widgetTitle)
                views.setOnClickPendingIntent(R.id.widget_header, openAppPending)
                views.setViewVisibility(R.id.widget_empty, if (rows.isEmpty()) View.VISIBLE else View.GONE)

                slotIds.forEachIndexed { idx, (rowId, titleId, badgeId) ->
                    val row = rows.getOrNull(idx)
                    if (row == null) {
                        views.setViewVisibility(rowId, View.GONE)
                    } else {
                        views.setViewVisibility(rowId, View.VISIBLE)
                        views.setTextViewText(titleId, row.notice.title)
                        views.setTextViewText(badgeId, row.badge)
                        val itemIntent = runCatching {
                            Intent(Intent.ACTION_VIEW, Uri.parse(row.notice.url))
                        }.getOrNull() ?: launchIntent
                        val pending = PendingIntent.getActivity(
                            ctx,
                            3501 + idx,
                            itemIntent,
                            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                        )
                        views.setOnClickPendingIntent(rowId, pending)
                    }
                }
                mgr.updateAppWidget(appWidgetId, views)
            }
        }
    }
}
