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
import app.planner.core.Meal
import app.planner.core.Meals
import app.planner.core.Rec
import app.planner.core.Recipe
import app.planner.core.Reminder
import app.planner.core.Scope
import app.planner.core.Setting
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
import kotlinx.serialization.json.JsonPrimitive

enum class Screen(val label: String) { TODAY("Today"), TODO("Todo"), AGENDA("Agenda"), HABITS("Habits"), MEALS("Meals"), SETTINGS("Settings") }
/** The switch at the top of Meals. */
enum class MealsTab(val label: String) { PLAN("Plan"), SHOPPING("Shopping"), HOME("At home"), RECIPES("Recipes") }

/** UI-level state and actions shared by the screens. */
class AppState(val repo: Repo, val sync: SyncClient, val scope: CoroutineScope) {
    val snackbar = SnackbarHostState()
    val shopAi = ShopAi(this)
    private var _screen by mutableStateOf(Screen.TODAY)
    var screen: Screen
        get() = _screen
        set(v) {
            if (v != _screen) { searching = false; query = "" }
            _screen = v
        }

    private var _mealsTab by mutableStateOf(MealsTab.entries.find { it.name == repo.prefs.mealsTab } ?: MealsTab.PLAN)
    /** remembered, so in the store the list is one tap away */
    var mealsTab: MealsTab
        get() = _mealsTab
        set(v) { _mealsTab = v; repo.prefs.mealsTab = v.name }
    /** the recipe whose sheet is open */
    var recipeOpen by mutableStateOf<String?>(null)
    val shopping get() = screen == Screen.MEALS && mealsTab == MealsTab.SHOPPING

    fun openMeals(tab: MealsTab) {
        mealsTab = tab
        screen = Screen.MEALS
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

    /** A recipe with just its name; its sheet opens for the rest. */
    fun addRecipe(title: String) {
        val r = Recipe(id = uuidv7(), title = title.trim(), slots = listOf("lunch", "dinner"), createdAt = repo.now())
        repo.commit(listOf(r), "added recipe")
        addOpen = false
        recipeOpen = r.id
    }

    /** Writes changes to the plan or to recipes, with what they give back to what's at home. */
    fun commitMeals(label: String, meals: List<Meal> = emptyList(), recipes: List<Recipe> = emptyList(), extra: List<Rec> = emptyList(), undoable: Boolean = true) =
        commit(repo.state.value.mealWrites(today, meals, recipes) + extra, label, undoable)

    fun setMeal(date: String, slot: String, label: String, change: (Meal) -> Meal) =
        commitMeals(label, listOf(change(Meals.new(date, slot))), undoable = false)

    /** A meal being ticked: its dialog asks how many doses were cooked. */
    var cooking by mutableStateOf<String?>(null)

    /** Ticking asks how many doses you cooked; ticked already: its ingredients go back. */
    fun toggleCooked(id: String) {
        if (repo.state.value.meals[id]?.cooked == true) tick(id) else cooking = id
    }
    /** Cooked: its ingredients come out of what's at home. Again: they go back. */
    fun tick(id: String, doses: Int? = null) {
        val s = repo.state.value
        val out = Meals.tick(s.meals, s.recipes, s.shopItems, today, id, doses)
        if (out.isNotEmpty()) repo.commit(out, if (s.meals[id]?.cooked == true) "not cooked" else "cooked")
    }
    fun setDoses(id: String, doses: Int?) {
        val s = repo.state.value
        val out = Meals.setDoses(s.meals, s.recipes, s.shopItems, id, doses)
        if (out.isNotEmpty()) repo.commit(out, "doses")
    }
    /** Makes a meal leftovers of a cooked one (`from` = its id). */
    fun eatAgain(date: String, slot: String, from: String) = setMeal(date, slot, "leftovers") { it.copy(kind = "leftovers", from = from) }

    /** You finished the leftovers: off the list, and coming meals that were going to use them become empty. */
    fun finishLeftovers(p: Meals.Planned) {
        val s = repo.state.value
        val out = Meals.finish(s.meals, s.recipes, today, p.meal.id)
        val n = out.count { it.deleted }
        commit(out, "${p.title} finished" + if (n > 0) ", $n coming ${if (n == 1) "meal is" else "meals are"} empty now" else "")
    }

    /** Puts typed text at home ("1 kg rice"). */
    fun addHome(text: String) {
        val it = Shop.addToHome(text, Shop.find(repo.state.value.shopItems, Shop.parse(text).title), repo.now()) ?: return
        repo.commit(listOf(it), "at home")
        highlight = it.id
    }

    /** Items your recipes use: kept at home once bought. */
    fun ingredientIds() = repo.state.value.let { Meals.items(it.recipes.values, it.shopItems) }

    fun reroll(date: String, slot: String) {
        val s = repo.state.value
        val m = Meals.reroll(s.meals, s.recipes.values, date, slot, uuidv7())
        if (m == null) message("No other recipe for $slot yet") else commitMeals("another recipe", listOf(m), undoable = false)
    }

    /** Fills two weeks from `from`; `replace` also swaps the random picks for new ones. */
    fun generateMeals(from: String, replace: Boolean) {
        val s = repo.state.value
        if (s.recipes.values.none { !it.deleted }) { message("Add some recipes first"); return }
        val changes = Meals.generate(s.meals, s.recipes.values, from, today, uuidv7(), replace = replace)
        val empty = Meals.describeEmpty(Meals.empty(s.meals + changes.associateBy { it.id }, from, Meals.PLAN_DAYS, today))
        val n = changes.count { !it.deleted }
        val text = (if (n > 0) "Planned $n meals" else "Nothing to fill") + (if (empty.isNotEmpty()) " · $empty: add more recipes" else "")
        // the first plan made by hand switches the weekly one on
        val first = if (s.mealPlanLast == null) listOf(Setting(id = "mealPlanLast", value = JsonPrimitive(today))) else emptyList()
        if (changes.isEmpty()) message(text) else commitMeals(text, changes, extra = first)
    }

    /** Puts typed text on the shopping list ("2 milk #dairy"); a known item comes back as it was. */
    fun addShop(text: String) {
        val p = Shop.parse(text)
        if (p.title.isEmpty()) return
        val known = Shop.find(repo.state.value.shopItems, p.title)
        val r = Shop.add(text, known, repo.now())
        val title = r.draft?.title ?: known?.title ?: p.title
        r.draft?.let { repo.commit(listOf(it), if (r.already) "quantity" else "added to the list") }
        if (r.already) message(if (r.draft != null) "$title was already on the list: updated" else "$title is already on the list")
        highlight = r.id
    }

    /** The cart empties itself at the end of the day: what was ticked before today counts as bought. */
    fun clearStaleCart() {
        val start = java.time.LocalDate.now().atStartOfDay(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli()
        val d = Shop.staleCart(repo.state.value.shopItems.values, start, ingredientIds())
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
