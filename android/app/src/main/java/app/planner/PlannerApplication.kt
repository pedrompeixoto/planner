package app.planner

import android.app.Application
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import app.planner.core.Setting
import app.planner.data.PlannerDb
import app.planner.data.Prefs
import app.planner.data.Repo
import app.planner.reminders.ReminderScheduler
import app.planner.sync.SyncClient
import app.planner.sync.SyncWorker
import java.time.ZoneId
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive

class PlannerApplication : Application() {
    lateinit var repo: Repo
        private set
    lateinit var sync: SyncClient
        private set
    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    @OptIn(FlowPreview::class)
    override fun onCreate() {
        super.onCreate()
        repo = Repo(PlannerDb.open(this), Prefs(this))
        sync = SyncClient(repo) {
            ensureTimeZone()
            // after a sync, so it never fills over another device's changes; also in the background
            repo.runWeeklyPlan()
            ReminderScheduler.reschedule(this)
        }
        appScope.launch {
            repo.load()
            if (!sync.configured()) ensureTimeZone()
            // re-plan alarms after local edits too (debounced)
            repo.state.drop(1).debounce(1_000).collect { ReminderScheduler.reschedule(this@PlannerApplication) }
        }
        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onStart(owner: LifecycleOwner) = sync.requestSync()
            override fun onStop(owner: LifecycleOwner) {
                appScope.launch { repo.flush() }
            }
        })
        SyncWorker.schedule(this)
        ReminderScheduler.ensureChannel(this)
        ReminderScheduler.reschedule(this)
    }

    /** Writes this device's zone if no device has yet; the worker needs it for web push. */
    private fun ensureTimeZone() {
        val s = repo.state.value.settings["timeZone"]
        if (s == null || s.deleted) repo.writeLocal(listOf(Setting(id = "timeZone", value = JsonPrimitive(ZoneId.systemDefault().id))))
    }
}
