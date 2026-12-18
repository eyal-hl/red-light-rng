package expo.modules.redlightwidget

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Narrow JS boundary for the Android widget (#87):
 * - `publishSnapshot(json)` stores the display snapshot, re-arms the claim-expiry alarm and re-renders
 *   every widget instance.
 * - `takePendingCommand()` returns and clears the single pending widget tap request.
 * Nothing else is exposed; there is no way to start tracking or write app data from here.
 */
class RedLightWidgetModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("RedLightWidget")

    Function("publishSnapshot") { snapshotJson: String ->
      val stored = WidgetStore.saveSnapshot(context, snapshotJson)
      if (stored) {
        // Every accepted write replaces the single expiry alarm (cancelled when unbounded).
        WidgetExpiry.reschedule(context, WidgetExpiry.validUntilOf(snapshotJson))
        WidgetRenderer.updateAll(context)
      }
      stored
    }

    Function("takePendingCommand") {
      WidgetStore.takeCommand(context)
    }
  }
}
