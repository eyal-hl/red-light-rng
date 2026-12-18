package expo.modules.redlightwidget

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import org.json.JSONObject

/**
 * Re-renders the widget when a published claim (armed / active / recording / finalizing) reaches its
 * `validUntilMs`, so a stale claim turns into the unknown state even when the launcher never asks for
 * an update (the widget uses `updatePeriodMillis=0`).
 *
 * Deliberately minimal:
 * - exactly ONE one-shot alarm, replaced on every snapshot write and cancelled when the new snapshot
 *   has no validity bound; never repeating;
 * - `AlarmManager.set` with `RTC` (wall clock; the non-wakeup type, not exact): it fires on the next
 *   device wake-up, needs no exact-alarm permission and adds no wake lock;
 * - an explicit, `FLAG_IMMUTABLE` broadcast to our own non-exported provider; no boot receiver. A
 *   reboot clears alarms; the renderer's boot-count check covers that case instead.
 */
internal object WidgetExpiry {
  const val ACTION_EXPIRE = "expo.modules.redlightwidget.ACTION_EXPIRE"
  private const val REQUEST_CODE = 3

  /** Replaces the single expiry alarm with one at [validUntilMs], or cancels it when null. */
  fun reschedule(context: Context, validUntilMs: Long?) {
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    val pending = expiryIntent(context)
    alarms.cancel(pending)
    if (validUntilMs != null) {
      alarms.set(AlarmManager.RTC, validUntilMs, pending)
    }
  }

  /** The `validUntilMs` of a stored snapshot JSON, or null when it has no validity bound. */
  fun validUntilOf(snapshotJson: String): Long? =
    try {
      val json = JSONObject(snapshotJson)
      if (json.has("validUntilMs") && !json.isNull("validUntilMs")) json.optLong("validUntilMs") else null
    } catch (ignored: Exception) {
      null
    }

  private fun expiryIntent(context: Context): PendingIntent {
    val intent = Intent(context, RedLightWidgetProvider::class.java).setAction(ACTION_EXPIRE)
    return PendingIntent.getBroadcast(
      context,
      REQUEST_CODE,
      intent,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
  }
}
