package expo.modules.redlightwidget

import android.content.Context
import android.provider.Settings
import org.json.JSONObject
import java.io.File
import java.util.UUID

/**
 * Local, bounded display cache for the widget plus the one pending widget request.
 *
 * - Files live in `noBackupFilesDir`, so a restored/auto-backed-up copy can never resurrect an old
 *   "ride active" display on another device.
 * - The snapshot is advisory display data only (status text, no coordinates or traces). The app
 *   always reconciles canonical state before acting.
 * - The request is consume-once: [takeCommand] returns it and deletes it atomically.
 */
internal object WidgetStore {
  private const val SNAPSHOT_FILE = "rlr_widget_snapshot.json"
  private const val COMMAND_FILE = "rlr_widget_command.json"
  private const val MAX_SNAPSHOT_CHARS = 4096

  private val lock = Any()

  data class StoredSnapshot(val json: JSONObject, val bootCount: Int)

  fun currentBootCount(context: Context): Int =
    try {
      Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, -1)
    } catch (ignored: Exception) {
      -1
    }

  /** Returns false (and stores nothing) when the payload is not a valid, bounded snapshot. */
  fun saveSnapshot(context: Context, snapshotJson: String): Boolean {
    if (snapshotJson.length > MAX_SNAPSHOT_CHARS) {
      return false
    }
    val parsed = try {
      JSONObject(snapshotJson)
    } catch (ignored: Exception) {
      return false
    }
    parsed.put("bootCount", currentBootCount(context))
    return synchronized(lock) {
      writeAtomically(File(context.noBackupFilesDir, SNAPSHOT_FILE), parsed.toString())
    }
  }

  fun loadSnapshot(context: Context): StoredSnapshot? {
    val text = synchronized(lock) { readOrNull(File(context.noBackupFilesDir, SNAPSHOT_FILE)) } ?: return null
    return try {
      val json = JSONObject(text)
      StoredSnapshot(json, json.optInt("bootCount", -1))
    } catch (ignored: Exception) {
      null
    }
  }

  /** Records the latest widget tap; a newer tap replaces an unconsumed older one. */
  fun putCommand(context: Context, action: String) {
    val payload = JSONObject()
      .put("id", UUID.randomUUID().toString())
      .put("action", action)
      .put("issuedAtMs", System.currentTimeMillis())
    synchronized(lock) {
      writeAtomically(File(context.noBackupFilesDir, COMMAND_FILE), payload.toString())
    }
  }

  /** Take-and-clear of the pending widget request; null when there is none. */
  fun takeCommand(context: Context): String? =
    synchronized(lock) {
      val file = File(context.noBackupFilesDir, COMMAND_FILE)
      val text = readOrNull(file)
      if (text != null) {
        file.delete()
      }
      text
    }

  private fun readOrNull(file: File): String? =
    try {
      if (file.exists()) file.readText() else null
    } catch (ignored: Exception) {
      null
    }

  private fun writeAtomically(target: File, text: String): Boolean =
    try {
      val tmp = File(target.parentFile, target.name + ".tmp")
      tmp.writeText(text)
      tmp.renameTo(target) || (target.delete() && tmp.renameTo(target))
    } catch (ignored: Exception) {
      false
    }
}
