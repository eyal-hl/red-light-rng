package expo.modules.redlightwidget

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * Non-exported trampoline for widget taps.
 *
 * The widget's PendingIntent targets this activity explicitly (FLAG_IMMUTABLE). It stores ONE
 * consume-once request ("start" or "view") and brings the app to the foreground through its normal
 * launcher entry. It never starts tracking itself: Android's background-start rules are respected
 * because the app opens in the foreground, and the app revalidates canonical state (open attempt,
 * permissions, recording/recalculation interlocks) before arming anything. Because the request lives
 * in app storage rather than in the launch intent, re-creating or re-delivering MainActivity can
 * never replay an old START.
 */
class WidgetActionActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    try {
      val requested = intent?.getStringExtra(WidgetRenderer.EXTRA_COMMAND)
      val command = if (requested == WidgetRenderer.COMMAND_START) WidgetRenderer.COMMAND_START else WidgetRenderer.COMMAND_VIEW
      WidgetStore.putCommand(applicationContext, command)
      val launch = packageManager.getLaunchIntentForPackage(packageName)
      if (launch != null) {
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
        startActivity(launch)
      }
    } catch (ignored: Exception) {
      // Never crash the app from a widget tap.
    } finally {
      finish()
    }
  }
}
