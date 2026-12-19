package app.planner.ui

import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.planner.core.AgendaItem
import app.planner.core.AgendaOps
import app.planner.core.DeleteText
import app.planner.core.Dates
import app.planner.core.Instance
import app.planner.core.Patch
import app.planner.core.QuickAdd
import app.planner.core.Rec
import app.planner.core.Reminder
import app.planner.core.Scope
import app.planner.core.SortKey
import app.planner.core.Shop
import app.planner.core.Habit
import app.planner.core.Task
import app.planner.core.uuidv7
import app.planner.data.Repo
import app.planner.sync.SyncClient
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

enum class Screen(val label: String) { TODAY("Today"), TODO("Todo"), AGENDA("Agenda"), HABITS("Habits"), SHOP("Shop"), SETTINGS("Settings") }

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
    /** the quick-add field is open above the dock (opened with +, a tap on a slot, "tap to add") */
    var addOpen by mutableStateOf(false)
    /** the dock slid away while scrolling down */
    var dockHidden by mutableStateOf(false)
    var today by mutableStateOf(Dates.today())
    var agendaDate by mutableStateOf(Dates.today())
    var scopeAsk by mutableStateOf<CompletableDeferred<Scope?>?>(null)
    /** set while the scope dialog asks about a delete: the entry's title */
    var scopeDeleting by mutableStateOf<String?>(null)
    var confirmAsk by mutableStateOf<ConfirmAsk?>(null)
    /** text the Agenda / Today quick-add field takes next (tap on an empty slot), with the keyboard */
    var quickAddPrefill by mutableStateOf<String?>(null)
    /** the entry being added from a slot: drawn on that day's grid until it's added or dropped */
    var draftSlot by mutableStateOf<DraftSlot?>(null)
    data class DraftSlot(val date: String, val from: Int, val to: Int, val title: String = "")

    /** The quick-add text changed: the draft box follows its times and title. */
    fun draftTextChanged(text: String) {
        val d = draftSlot ?: return
        val q = QuickAdd.parse(text, d.date)
        val st = q.start?.let(Dates::toMinutes)
        draftSlot = if (st == null) null else d.copy(from = st, to = q.end?.let(Dates::toMinutes)?.takeIf { it > st } ?: (st + 60), title = q.title)
    }

    /** A top-level task at the end of the list. */
    fun addTask(title: String) {
        val last = repo.state.value.tasks.values.filter { !it.deleted && it.parentId == null }.maxOfOrNull { it.sortKey }
        repo.commit(listOf(Task(id = uuidv7(), title = title, sortKey = SortKey.safeBetween(last, null), createdAt = repo.now())), "added")
    }

    /** "Gym 3/w", "Read 10/m", or just a title (once a week). */
    fun addHabit(text: String) {
        val m = Regex("^(.*?)\\s+(\\d+)(/[wm])?$").find(text)
        val title = m?.groupValues?.get(1) ?: text
        val target = m?.groupValues?.get(2)?.toIntOrNull()?.coerceIn(1, 31) ?: 1
        val last = repo.state.value.habits.values.filter { !it.deleted }.maxOfOrNull { it.sortKey }
        repo.commit(
            listOf(Habit(id = uuidv7(), title = title, target = target, period = if (m?.groupValues?.get(3) == "/m") "month" else "week",
                sortKey = SortKey.between(last, null), createdAt = repo.now())),
            "added habit",
        )
    }

    /** Puts typed text on the shopping list ("2 milk #dairy"); a known item comes back as it was. */
    fun addShop(text: String) {
        val p = Shop.parse(text)
        if (p.title.isEmpty()) return
        val r = Shop.add(text, repo.state.value.shopItems[Shop.id(p.title)], repo.now())
        r.draft?.let { repo.commit(listOf(it), if (r.already) "quantity" else "added to the list") }
        if (r.already) message(if (r.draft != null) "${p.title} was already on the list: updated" else "${p.title} is already on the list")
        highlight = r.id
    }

    /** The cart empties itself at the end of the day: what was ticked before today counts as bought. */
    fun clearStaleCart() {
        val start = java.time.LocalDate.now().atStartOfDay(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli()
        val d = Shop.staleCart(repo.state.value.shopItems.values, start)
        if (d.isNotEmpty()) repo.commit(d, "cart cleared")
    }

    /** Tap on an empty slot: a 1 h entry from that half hour, title still to type. */
    fun startEntryAt(date: String, minute: Int, end: Int = minute + 60) {
        val st = minute.coerceIn(0, 23 * 60 + 45)
        val en = end.coerceIn(st + 15, 23 * 60 + 59)
        quickAddPrefill = Dates.fromMinutes(st) + "-" + Dates.fromMinutes(en) + " "
        draftSlot = DraftSlot(date, st, en)
    }

    /** A delete question; `alt` adds a third choice (habits: "Archive instead"). */
    class ConfirmAsk(val text: String, val alt: String?, val answer: CompletableDeferred<Answer>)
    enum class Answer { CANCEL, CONFIRM, ALT }

    /** Asks if the confirmDelete setting is on; otherwise confirms at once. */
    suspend fun confirmDelete(text: String, alt: String? = null): Answer {
        if (!repo.state.value.confirmDelete) return Answer.CONFIRM
        val d = CompletableDeferred<Answer>()
        confirmAsk = ConfirmAsk(text, alt, d)
        return d.await().also { confirmAsk = null }
    }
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

    suspend fun askScope(inst: Instance, patch: Patch? = null, deleting: Boolean = false): Scope? {
        if (!inst.isOccurrence) return Scope.ALL
        val d = CompletableDeferred<Scope?>()
        scopeDeleting = if (deleting) inst.title else null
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

    /** Repeating: the scope dialog is the question; otherwise asks first (setting). */
    fun deleteInst(inst: Instance) = scope.launch {
        if (!inst.isOccurrence && confirmDelete(DeleteText.entry(inst.title)) != Answer.CONFIRM) return@launch
        val s = askScope(inst, deleting = true) ?: return@launch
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
