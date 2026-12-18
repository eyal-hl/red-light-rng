package expo.modules.redlightwidget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.os.Bundle

/**
 * Launcher-facing AppWidget provider. It only renders the persisted display snapshot; it never reads
 * the database, never starts tracking and registers no periodic or boot-time work. Called by the
 * system on widget creation, resize, app update and device restart (re-rendering the stored snapshot,
 * which is then shown as unknown/stale if it claimed tracking before the reboot).
 */
class RedLightWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    for (appWidgetId in appWidgetIds) {
      WidgetRenderer.update(context, appWidgetManager, appWidgetId)
    }
  }

  override fun onAppWidgetOptionsChanged(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetId: Int,
    newOptions: Bundle,
  ) {
    WidgetRenderer.update(context, appWidgetManager, appWidgetId)
  }
}
