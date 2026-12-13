package app.planner.ui

import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.planner.core.AgendaItem
import app.planner.core.AgendaOps
import app.planner.core.Dates
import app.planner.core.Instance
import app.planner.core.Patch
import app.planner.core.QuickAdd
import app.planner.core.Rec
import app.planner.core.Reminder
import app.planner.core.Scope
import app.planner.core.SortKey
import app.planner.core.uuidv7
import app.planner.data.Repo
import app.planner.sync.SyncClient
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

enum class Screen(val label: String) { TODAY("Today"), TODO("Todo"), AGENDA("Agenda"), HABITS("Habits"), SETTINGS("Settings") }

/** UI-level state and actions shared by the screens. */
class AppState(val repo: Repo, val sync: SyncClient, val scope: CoroutineScope) {
    val snackbar = SnackbarHostState()
    private var _screen by mutableStateOf(Screen.TODAY)
    var screen: Screen
        get() = _screen
        set(v) {
            if (v != _screen) { searching = false; query = "" }
            _screen = v
        }

    /** per-screen search (Todo, Agenda) */
    var searching by mutableStateOf(false)
    var query by mutableStateOf("")
    /** an entry or task to highlight briefly after jumping to it from search */
    var highlight by mutableStateOf<String?>(null)

    fun closeSearch() {
        searching = false
        query = ""
    }
    var today by mutableStateOf(Dates.today())
    var agendaDate by mutableStateOf(Dates.today())
    var scopeAsk by mutableStateOf<CompletableDeferred<Scope?>?>(null)
    var editing by mutableStateOf<String?>(null) // agenda instance key
    var trueBlack by mutableStateOf(repo.prefs.trueBlack)

    fun refreshToday() {
        val t = Dates.today()
        if (t != today) {
            if (agendaDate == today) agendaDate = t
            today = t
        }
    }

    /** Commits as one step and offers Undo in a snackbar. */
    fun commit(recs: List<Rec>, label: String, undoable: Boolean = true) {
        repo.commit(recs, label)
        if (undoable) scope.launch {
            snackbar.currentSnackbarData?.dismiss()
            val r = snackbar.showSnackbar(label.replaceFirstChar { it.uppercase() }, "Undo", duration = SnackbarDuration.Short)
            if (r == SnackbarResult.ActionPerformed) repo.undo()
        }
    }

    fun message(text: String) = scope.launch {
        snackbar.currentSnackbarData?.dismiss()
        snackbar.showSnackbar(text, duration = SnackbarDuration.Short)
    }

    suspend fun askScope(inst: Instance, patch: Patch? = null): Scope? {
        if (!inst.isOccurrence) return Scope.ALL
        val d = CompletableDeferred<Scope?>()
        scopeAsk = d
        val s = d.await()
        scopeAsk = null
        if (s != null && patch != null && !AgendaOps.scopeAllowed(inst, patch, s)) {
            message("One occurrence can't switch between timed and day task")
            return null
        }
        return s
    }

    fun editInst(inst: Instance, patch: Patch, label: String = "edited") = scope.launch {
        val s = askScope(inst, patch) ?: return@launch
        commit(AgendaOps.edit(repo.ops, inst, patch, s), label)
    }

    fun deleteInst(inst: Instance) = scope.launch {
        val s = askScope(inst) ?: return@launch
        commit(AgendaOps.delete(repo.ops, inst, s), "deleted")
    }

    fun toggleInst(inst: Instance) {
        commit(AgendaOps.toggle(repo.ops, inst, today), if (inst.done) "marked not done" else "done", undoable = false)
    }

    /** Creates an agenda item from quick-add text on `date`. */
    fun quickAdd(text: String, date: String): String? {
        val q = QuickAdd.parse(text, date)
        if (q.title.isBlank()) return null
        val s = repo.state.value
        val last = s.agenda.values.filter { !it.deleted && it.date == date && it.start == null }.maxOfOrNull { it.sortKey }
        val item = AgendaItem(
            id = uuidv7(), date = date, start = q.start, end = q.end, title = q.title,
            rollover = q.rollover ?: s.rolloverDefault, sortKey = SortKey.between(last, null), repeat = q.repeat,
        )
        val recs = mutableListOf<Rec>(item)
        q.reminder?.let { recs.add(Reminder(id = uuidv7(), itemId = item.id, offsetMinutes = it.offsetMinutes, atTime = it.atTime)) }
        commit(recs, "added", undoable = false)
        return item.id
    }
}
