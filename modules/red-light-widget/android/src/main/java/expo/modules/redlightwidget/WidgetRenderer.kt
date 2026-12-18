package expo.modules.redlightwidget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.text.format.DateFormat
import android.util.Log
import android.widget.RemoteViews
import org.json.JSONObject
import java.util.Date

/**
 * Renders the persisted display snapshot into RemoteViews.
 *
 * The snapshot's text comes verbatim from the app's pure TypeScript projection. This renderer only
 * adds (a) static clock-time captions, never a running timer, and (b) the stale/unknown fallback, so
 * the widget never claims a ride is armed/active on weak evidence: after a reboot (boot count
 * changed), after the snapshot's validity window, or when nothing was ever published.
 */
internal object WidgetRenderer {
  const val EXTRA_COMMAND = "expo.modules.redlightwidget.extra.COMMAND"
  const val COMMAND_START = "start"
  const val COMMAND_VIEW = "view"

  private const val TAG = "RedLightWidget"
  private const val ACTION_PREFIX = "expo.modules.redlightwidget.action."
  private const val REQUEST_START = 1
  private const val REQUEST_VIEW = 2

  /** Below this widget height (dp) the short/wide layout is used. */
  private const val SHORT_HEIGHT_DP = 100

  /** Below this widget height (dp) the optional caption line is hidden. */
  private const val COMPACT_HEIGHT_DP = 140
  private const val CLOCK_SKEW_MS = 5 * 60 * 1000L

  private data class Model(
    val title: String,
    val detail: String,
    val caption: String?,
    val actionLabel: String,
    val command: String,
    val caution: Boolean,
  )

  fun updateAll(context: Context) {
    val manager = AppWidgetManager.getInstance(context)
    val ids = manager.getAppWidgetIds(ComponentName(context, RedLightWidgetProvider::class.java))
    for (appWidgetId in ids) {
      update(context, manager, appWidgetId)
    }
  }

  fun update(context: Context, manager: AppWidgetManager, appWidgetId: Int) {
    try {
      manager.updateAppWidget(appWidgetId, build(context, manager, appWidgetId))
    } catch (error: Exception) {
      // A widget problem must never take the app (and its tracking) down.
      Log.w(TAG, "Could not render widget $appWidgetId", error)
    }
  }

  private fun build(context: Context, manager: AppWidgetManager, appWidgetId: Int): RemoteViews {
    val minHeightDp = manager.getAppWidgetOptions(appWidgetId).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0)
    val wide = minHeightDp in 1 until SHORT_HEIGHT_DP
    val showCaption = !wide && (minHeightDp == 0 || minHeightDp >= COMPACT_HEIGHT_DP)
    val model = resolveModel(context)

    val views = RemoteViews(context.packageName, if (wide) R.layout.rlr_widget_wide else R.layout.rlr_widget)
    views.setTextViewText(R.id.rlr_widget_title, model.title)
    views.setTextColor(
      R.id.rlr_widget_title,
      context.getColor(if (model.caution) R.color.rlr_widget_caution else R.color.rlr_widget_text),
    )
    views.setTextViewText(R.id.rlr_widget_detail, model.detail)
    if (showCaption && model.caption != null) {
      views.setTextViewText(R.id.rlr_widget_caption, model.caption)
      views.setViewVisibility(R.id.rlr_widget_caption, android.view.View.VISIBLE)
    } else {
      views.setViewVisibility(R.id.rlr_widget_caption, android.view.View.GONE)
    }

    views.setTextViewText(R.id.rlr_widget_action, model.actionLabel)
    val primary = model.command == COMMAND_START
    views.setInt(
      R.id.rlr_widget_action,
      "setBackgroundResource",
      if (primary) R.drawable.rlr_widget_button_primary else R.drawable.rlr_widget_button_secondary,
    )
    views.setTextColor(
      R.id.rlr_widget_action,
      context.getColor(if (primary) R.color.rlr_widget_on_primary else R.color.rlr_widget_text),
    )
    views.setContentDescription(R.id.rlr_widget_action, "${model.actionLabel}. ${model.title}. ${model.detail}")

    // The button carries the real request (START only when idle); the body is navigation only.
    views.setOnClickPendingIntent(R.id.rlr_widget_action, pendingIntent(context, model.command))
    views.setOnClickPendingIntent(R.id.rlr_widget_root, pendingIntent(context, COMMAND_VIEW))
    return views
  }

  private fun resolveModel(context: Context): Model {
    val stored = WidgetStore.loadSnapshot(context) ?: return setupModel(context)
    return try {
      val json = stored.json
      val now = System.currentTimeMillis()
      val claimsTracking = json.optBoolean("claimsTracking", false)
      val publishedAt = json.optLong("publishedAtMs", 0L)
      val validUntil = optLongOrNull(json, "validUntilMs")
      val bootNow = WidgetStore.currentBootCount(context)

      val rebooted = claimsTracking && stored.bootCount >= 0 && bootNow >= 0 && stored.bootCount != bootNow
      val expired = validUntil != null && now >= validUntil
      val clockWentBack = claimsTracking && publishedAt - now > CLOCK_SKEW_MS
      if (rebooted || expired || clockWentBack) {
        return unknownModel(context)
      }

      val title = json.optString("title", "")
      val detail = json.optString("detail", "")
      val actionLabel = json.optString("actionLabel", "")
      if (title.isEmpty() || actionLabel.isEmpty()) {
        return unknownModel(context)
      }
      val status = json.optString("status", "")
      val command = if (json.optString("actionCommand", COMMAND_VIEW) == COMMAND_START) COMMAND_START else COMMAND_VIEW

      val captionParts = mutableListOf<String>()
      val startedAt = optLongOrNull(json, "startedAtMs")
      if (status == "active" && startedAt != null) {
        captionParts.add(context.getString(R.string.rlr_widget_caption_started, formatTime(context, startedAt)))
      }
      if (claimsTracking && publishedAt > 0L) {
        captionParts.add(context.getString(R.string.rlr_widget_caption_updated, formatTime(context, publishedAt)))
      }
      Model(
        title = title,
        detail = detail,
        caption = if (captionParts.isEmpty()) null else captionParts.joinToString(context.getString(R.string.rlr_widget_caption_separator)),
        actionLabel = actionLabel,
        command = command,
        caution = status == "armed" || status == "finalizing" || status == "recording",
      )
    } catch (ignored: Exception) {
      unknownModel(context)
    }
  }

  private fun optLongOrNull(json: JSONObject, key: String): Long? =
    if (json.has(key) && !json.isNull(key)) json.optLong(key) else null

  private fun formatTime(context: Context, epochMs: Long): String =
    DateFormat.getTimeFormat(context).format(Date(epochMs))

  private fun setupModel(context: Context) = Model(
    title = context.getString(R.string.rlr_widget_setup_title),
    detail = context.getString(R.string.rlr_widget_setup_detail),
    caption = null,
    actionLabel = context.getString(R.string.rlr_widget_open),
    command = COMMAND_VIEW,
    caution = false,
  )

  private fun unknownModel(context: Context) = Model(
    title = context.getString(R.string.rlr_widget_unknown_title),
    detail = context.getString(R.string.rlr_widget_unknown_detail),
    caption = null,
    actionLabel = context.getString(R.string.rlr_widget_open),
    command = COMMAND_VIEW,
    caution = true,
  )

  /** Explicit, immutable PendingIntent to the app's own non-exported trampoline activity. */
  private fun pendingIntent(context: Context, command: String): PendingIntent {
    val intent = Intent(context, WidgetActionActivity::class.java)
      .setAction(ACTION_PREFIX + command)
      .putExtra(EXTRA_COMMAND, command)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(
      context,
      if (command == COMMAND_START) REQUEST_START else REQUEST_VIEW,
      intent,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
  }
}
