package app.planner.data

import android.content.Context
import android.content.SharedPreferences
import app.planner.core.uuidv7
import androidx.core.content.edit

/** Device-local state (never synced). */
class Prefs(context: Context) {
    private val p: SharedPreferences = context.getSharedPreferences("planner", Context.MODE_PRIVATE)

    val deviceId: String = p.getString("deviceId", null) ?: ("android-" + uuidv7()).also { id -> p.edit { putString("deviceId", id) } }

    var serverUrl: String
        get() = p.getString("serverUrl", "") ?: ""
        set(v) = p.edit { putString("serverUrl", v) }
    var token: String
        get() = p.getString("token", "") ?: ""
        set(v) = p.edit { putString("token", v) }
    var cursor: Long
        get() = p.getLong("cursor:$serverUrl", 0)
        set(v) = p.edit { putLong("cursor:$serverUrl", v) }
    var clockOffset: Long
        get() = p.getLong("clockOffset", 0)
        set(v) = p.edit { putLong("clockOffset", v) }
    var trueBlack: Boolean
        get() = p.getBoolean("trueBlack", true)
        set(v) = p.edit { putBoolean("trueBlack", v) }
    var reminders: Boolean
        get() = p.getBoolean("reminders", true)
        set(v) = p.edit { putBoolean("reminders", v) }
    var folded: Set<String>
        get() = p.getStringSet("folded", emptySet()) ?: emptySet()
        set(v) = p.edit { putStringSet("folded", v) }
    /** the part of Meals that was open last */
    var mealsTab: String
        get() = p.getString("mealsTab", "") ?: ""
        set(v) = p.edit { putString("mealsTab", v) }
    var lastSyncAt: Long
        get() = p.getLong("lastSyncAt", 0)
        set(v) = p.edit { putLong("lastSyncAt", v) }
    var scheduledAlarms: Set<String>
        get() = p.getStringSet("alarms", emptySet()) ?: emptySet()
        set(v) = p.edit { putStringSet("alarms", v) }
}
