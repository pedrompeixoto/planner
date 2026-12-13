package app.planner.reminders

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import app.planner.MainActivity
import app.planner.PlannerApplication
import app.planner.R
import app.planner.core.Agenda
import app.planner.core.Dates
import app.planner.core.FireTime
import app.planner.core.Reminders
import app.planner.data.Snapshot
import java.time.ZoneId
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Exact alarms for the next 7 days of fire times (spec/data-model.md "Reminder"),
 * refreshed after each sync, each local edit, each fired alarm and each reboot.
 */
object ReminderScheduler {
    private const val CHANNEL = "reminders"
    private const val HORIZON = 7L * 24 * 3_600_000

    fun upcoming(s: Snapshot, from: Long, to: Long, zone: ZoneId = ZoneId.systemDefault()): List<FireTime> {
        val occs = Agenda.indexOccurrences(s.occurrences.values)
        val fromDate = Dates.today(zone, from)
        val toDate = Dates.today(zone, to)
        return s.reminders.values
            .filter { !it.deleted && "android" in it.devices }
            .flatMap { Reminders.fireTimes(it, s.agenda[it.itemId], occs[it.itemId], fromDate, toDate, from, to, zone) }
            .sortedBy { it.fireAt }
    }

    fun reschedule(context: Context) {
        val app = context.applicationContext as PlannerApplication
        CoroutineScope(Dispatchers.Default).launch {
            app.repo.load()
            apply(context, app.repo.state.value, app.repo.prefs.reminders)
        }
    }

    private fun intentFor(context: Context, f: FireTime?, tag: String): PendingIntent {
        val i = Intent(context, ReminderReceiver::class.java).setAction("app.planner.REMIND").putExtra("tag", tag)
        if (f != null) {
            i.putExtra("title", f.instance.title)
            i.putExtra("body", f.instance.start?.let { s -> s + (f.instance.end?.let { "–$it" } ?: "") } ?: "Today")
        }
        return PendingIntent.getBroadcast(context, tag.hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    @Synchronized
    private fun apply(context: Context, s: Snapshot, enabled: Boolean) {
        val prefs = (context.applicationContext as PlannerApplication).repo.prefs
        val am = context.getSystemService(AlarmManager::class.java)
        val now = System.currentTimeMillis()
        val due = if (enabled) upcoming(s, now, now + HORIZON).take(400) else emptyList()
        val wanted = due.associateBy { "${it.reminderId}:${it.fireAt}" }
        for (tag in prefs.scheduledAlarms - wanted.keys) am.cancel(intentFor(context, null, tag))
        val canExact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
        for ((tag, f) in wanted) {
            val pi = intentFor(context, f, tag)
            if (canExact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, f.fireAt, pi)
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, f.fireAt, pi)
        }
        prefs.scheduledAlarms = wanted.keys
    }

    fun ensureChannel(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_HIGH))
        }
    }

    fun show(context: Context, tag: String, title: String, body: String) {
        ensureChannel(context)
        val open = PendingIntent.getActivity(
            context, 0, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val n = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(body)
            .setContentIntent(open)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(tag, 1, n)
        } catch (_: SecurityException) {
            // notification permission not granted
        }
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val tag = intent.getStringExtra("tag") ?: return
        ReminderScheduler.show(context, tag, intent.getStringExtra("title") ?: "Reminder", intent.getStringExtra("body") ?: "")
        ReminderScheduler.reschedule(context)
    }
}

/** Reboots, app updates and clock / time zone changes drop or shift alarms: reschedule. */
class RescheduleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        ReminderScheduler.reschedule(context)
    }
}
