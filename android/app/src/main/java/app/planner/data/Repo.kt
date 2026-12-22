package app.planner.data

import app.planner.core.AgendaItem
import app.planner.core.Codec
import app.planner.core.Habit
import app.planner.core.HabitLog
import app.planner.core.Dates
import app.planner.core.Meal
import app.planner.core.Meals
import app.planner.core.Occurrence
import app.planner.core.OpsCtx
import app.planner.core.PlannerJson
import app.planner.core.Rec
import app.planner.core.Recipe
import app.planner.core.RecordType
import app.planner.core.Reminder
import app.planner.core.Setting
import app.planner.core.ShopItem
import app.planner.core.Task
import app.planner.core.uuidv7
import app.planner.core.wins
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject

/** Immutable view of all records; a write publishes a new one (only changed maps are copied). */
data class Snapshot(
    val tasks: Map<String, Task> = emptyMap(),
    val agenda: Map<String, AgendaItem> = emptyMap(),
    val occurrences: Map<String, Occurrence> = emptyMap(),
    val habits: Map<String, Habit> = emptyMap(),
    val habitLogs: Map<String, HabitLog> = emptyMap(),
    val reminders: Map<String, Reminder> = emptyMap(),
    val settings: Map<String, Setting> = emptyMap(),
    val shopItems: Map<String, ShopItem> = emptyMap(),
    val recipes: Map<String, Recipe> = emptyMap(),
    val meals: Map<String, Meal> = emptyMap(),
) {
    fun get(type: String, id: String): Rec? = when (type) {
        RecordType.TASK -> tasks[id]
        RecordType.AGENDA -> agenda[id]
        RecordType.OCCURRENCE -> occurrences[id]
        RecordType.HABIT -> habits[id]
        RecordType.HABIT_LOG -> habitLogs[id]
        RecordType.REMINDER -> reminders[id]
        RecordType.SETTING -> settings[id]
        RecordType.SHOP_ITEM -> shopItems[id]
        RecordType.RECIPE -> recipes[id]
        RecordType.MEAL -> meals[id]
        else -> null
    }

    fun with(changes: List<Rec>): Snapshot {
        if (changes.isEmpty()) return this
        fun <T : Rec> upd(m: Map<String, T>, cls: Class<T>): Map<String, T> {
            val mine = changes.filter { cls.isInstance(it) }
            if (mine.isEmpty()) return m
            val out = HashMap(m)
            for (r in mine) out[r.id] = cls.cast(r)!!
            return out
        }
        return Snapshot(
            upd(tasks, Task::class.java), upd(agenda, AgendaItem::class.java), upd(occurrences, Occurrence::class.java),
            upd(habits, Habit::class.java), upd(habitLogs, HabitLog::class.java), upd(reminders, Reminder::class.java),
            upd(settings, Setting::class.java), upd(shopItems, ShopItem::class.java),
            upd(recipes, Recipe::class.java), upd(meals, Meal::class.java),
        )
    }

    /** Changes to the plan or to recipes, with what they give back to what's at home (Meals.writes). */
    fun mealWrites(today: String, changes: List<Meal> = emptyList(), recipeChanges: List<Recipe> = emptyList()): List<Rec> =
        Meals.writes(meals, shopItems, today, changes, recipeChanges)

    /** What the meals still to cook need, by shopping item. */
    fun needs(today: String, items: Map<String, ShopItem> = shopItems) = Meals.needs(Meals.plan(meals.values, recipes), today, items)

    val rolloverDefault: Boolean
        get() = (settings["rolloverDefault"]?.takeIf { !it.deleted }?.value as? JsonPrimitive)?.booleanOrNull ?: true
    val confirmDelete: Boolean
        get() = (settings["confirmDelete"]?.takeIf { !it.deleted }?.value as? JsonPrimitive)?.booleanOrNull ?: true
    val dayStartHour: Int get() = (settings["dayStartHour"]?.value as? JsonPrimitive)?.content?.toIntOrNull() ?: 6
    val dayEndHour: Int get() = (settings["dayEndHour"]?.value as? JsonPrimitive)?.content?.toIntOrNull() ?: 23
    /** weekday the meal plan fills itself: 1 = Mon … 7 = Sun, 0 = only by hand */
    val mealPlanDay: Int get() = (settings["mealPlanDay"]?.takeIf { !it.deleted }?.value as? JsonPrimitive)?.content?.toIntOrNull() ?: 5
    /** date of the last weekly run; null until the first plan is made by hand */
    val mealPlanLast: String? get() = (settings["mealPlanLast"]?.takeIf { !it.deleted }?.value as? JsonPrimitive)?.contentOrNull
    val timeZone: String? get() = (settings["timeZone"]?.takeIf { !it.deleted }?.value as? JsonPrimitive)?.content
}

private data class Step(val label: String, val before: List<Rec?>, val after: List<Rec>)

/**
 * The in-memory store (spec: local-first). Reads and writes hit memory; Room is
 * written a moment later on a background thread, and changes queue in the outbox.
 */
class Repo(private val db: PlannerDb, val prefs: Prefs) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val _state = MutableStateFlow(Snapshot())
    val state: StateFlow<Snapshot> = _state
    private val _loaded = MutableStateFlow(false)
    val loaded: StateFlow<Boolean> = _loaded

    private val lock = Any()
    private val raw = HashMap<String, JsonObject>()
    private val outbox = LinkedHashSet<String>()
    private val dirty = LinkedHashMap<String, Rec>()
    private val outboxDirty = LinkedHashMap<String, Boolean>()
    private val undo = ArrayDeque<Step>()
    private val writeListeners = ArrayList<() -> Unit>()
    private var flushJob: Job? = null
    private val flushMutex = Mutex()
    private val loadMutex = Mutex()

    private fun key(type: String, id: String) = "$type/$id"

    suspend fun load() = loadMutex.withLock {
        if (_loaded.value) return@withLock
        val rows = db.dao().all()
        val ob = db.dao().outbox()
        val recs = ArrayList<Rec>(rows.size)
        synchronized(lock) {
            for (row in rows) {
                val obj = runCatching { PlannerJson.parseToJsonElement(row.json).jsonObject }.getOrNull() ?: continue
                val r = Codec.decode(obj) ?: continue
                raw[key(r.type, r.id)] = obj
                recs.add(r)
            }
            ob.forEach { outbox.add(it.key) }
        }
        _state.value = Snapshot().with(recs)
        _loaded.value = true
    }

    fun now() = System.currentTimeMillis() + prefs.clockOffset

    // ---- local writes -------------------------------------------------------------

    fun commit(recs: List<Rec>, label: String = "change"): List<Rec> {
        if (recs.isEmpty()) return emptyList()
        val before = recs.map { _state.value.get(it.type, it.id) }
        val after = writeLocal(recs)
        synchronized(lock) {
            undo.addLast(Step(label, before, after))
            if (undo.size > 100) undo.removeFirst()
        }
        return after
    }

    fun writeLocal(recs: List<Rec>): List<Rec> {
        val t = now()
        val out: List<Rec>
        synchronized(lock) {
            val snap = _state.value
            out = recs.map { r ->
                val prev = snap.get(r.type, r.id)
                r.stamped(maxOf(t, (prev?.updatedAt ?: 0) + 1), prefs.deviceId)
            }
            for (r in out) {
                val k = key(r.type, r.id)
                raw[k] = Codec.merge(raw[k], r)
                dirty[k] = r
                outbox.add(k)
                outboxDirty[k] = true
            }
            _state.value = snap.with(out)
        }
        scheduleFlush()
        writeListeners.forEach { it() }
        return out
    }

    /**
     * The weekly meal plan, if it's due: fills the two weeks from next Monday. Seeded by that date, so
     * two devices running it at once pick the same meals. Not an undo step: nobody pressed anything.
     */
    fun runWeeklyPlan() {
        val s = _state.value
        val today = Dates.today()
        val from = Meals.autoFrom(today, s.mealPlanDay, s.mealPlanLast) ?: return
        if (s.recipes.values.none { !it.deleted }) return
        val changes = Meals.generate(s.meals, s.recipes.values, from, today, seed = from)
        writeLocal(s.mealWrites(today, changes) + Setting(id = "mealPlanLast", value = JsonPrimitive(today)))
    }

    fun onLocalWrite(fn: () -> Unit) {
        writeListeners.add(fn)
    }

    /** Undoes the last step; returns its label. */
    fun undo(): String? {
        val step = synchronized(lock) { undo.removeLastOrNull() } ?: return null
        writeLocal(step.before.mapIndexed { i, b -> b ?: step.after[i].withDeleted(true) })
        return step.label
    }

    // ---- sync ---------------------------------------------------------------------

    fun pending(): List<JsonObject> = synchronized(lock) { outbox.mapNotNull { raw[it] } }
    val pendingCount: Int get() = synchronized(lock) { outbox.size }

    fun acknowledge(sent: List<JsonObject>) {
        synchronized(lock) {
            val snap = _state.value
            for (o in sent) {
                val r = Codec.decode(o) ?: continue
                val cur = snap.get(r.type, r.id)
                if (cur == null || (cur.updatedAt == r.updatedAt && cur.deviceId == r.deviceId)) dropOutbox(key(r.type, r.id))
            }
        }
        scheduleFlush()
    }

    private fun dropOutbox(k: String) {
        if (outbox.remove(k)) outboxDirty[k] = false
    }

    fun applyRemote(objs: List<JsonObject>): Int {
        val changed = ArrayList<Rec>()
        synchronized(lock) {
            val snap = _state.value
            for (o in objs) {
                if (!Codec.isEnvelope(o)) continue
                val r = Codec.decode(o) ?: continue
                if (!wins(r, snap.get(r.type, r.id))) continue
                val k = key(r.type, r.id)
                raw[k] = o
                dirty[k] = r
                dropOutbox(k)
                changed.add(r)
            }
            if (changed.isNotEmpty()) _state.value = snap.with(changed)
        }
        if (changed.isNotEmpty()) scheduleFlush()
        return changed.size
    }

    // ---- persistence --------------------------------------------------------------

    private fun scheduleFlush() {
        if (flushJob?.isActive == true) return
        flushJob = scope.launch {
            delay(50)
            flush()
        }
    }

    suspend fun flush() = flushMutex.withLock {
        val rows: List<RecordRow>
        val add: List<OutboxRow>
        val del: List<String>
        synchronized(lock) {
            rows = dirty.map { (k, r) -> RecordRow(r.type, r.id, raw[k].toString(), r.updatedAt, r.deviceId, r.deleted) }
            add = outboxDirty.filterValues { it }.keys.map { OutboxRow(it) }
            del = outboxDirty.filterValues { !it }.keys.toList()
            dirty.clear()
            outboxDirty.clear()
        }
        if (rows.isNotEmpty()) db.dao().upsert(rows)
        if (add.isNotEmpty()) db.dao().addOutbox(add)
        if (del.isNotEmpty()) del.chunked(500).forEach { db.dao().removeOutbox(it) }
    }

    // ---- helpers for agenda ops --------------------------------------------------------

    val ops = object : OpsCtx {
        override fun occurrencesOf(seriesId: String) =
            _state.value.occurrences.values.filter { !it.deleted && it.seriesId == seriesId }
        override fun remindersOf(itemId: String) =
            _state.value.reminders.values.filter { !it.deleted && it.itemId == itemId }
        override fun newId() = uuidv7()
    }
}
