package app.planner.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull

// Record types: spec/data-model.md. Field names and JSON match the web client exactly.

val PlannerJson = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
    explicitNulls = true
}

object RecordType {
    const val TASK = "task"
    const val AGENDA = "agenda"
    const val OCCURRENCE = "occurrence"
    const val HABIT = "habit"
    const val HABIT_LOG = "habitLog"
    const val REMINDER = "reminder"
    const val SETTING = "setting"
    const val SHOP_ITEM = "shopItem"
    const val RECIPE = "recipe"
    const val MEAL = "meal"
    val ALL = listOf(TASK, AGENDA, OCCURRENCE, HABIT, HABIT_LOG, REMINDER, SETTING, SHOP_ITEM, RECIPE, MEAL)
}

sealed interface Rec {
    val type: String
    val id: String
    val updatedAt: Long
    val deviceId: String
    val deleted: Boolean
    fun stamped(updatedAt: Long, deviceId: String): Rec
    fun withDeleted(deleted: Boolean): Rec
}

@Serializable
data class Task(
    override val id: String,
    override val updatedAt: Long = 0,
    override val deviceId: String = "",
    override val deleted: Boolean = false,
    val title: String,
    val notes: String = "",
    val parentId: String? = null,
    val done: Boolean = false,
    val completedAt: Long? = null,
    val sortKey: String,
    val tags: List<String> = emptyList(),
    val createdAt: Long = 0,
    override val type: String = RecordType.TASK,
) : Rec {
    override fun stamped(updatedAt: Long, deviceId: String) = copy(updatedAt = updatedAt, deviceId = deviceId)
    override fun withDeleted(deleted: Boolean) = copy(deleted = deleted)
}

@Serializable
data class Repeat(
    val freq: String, // daily | weekly | monthly | yearly
    val interval: Int = 1,
    val weekdays: List<Int> = emptyList(),
    val monthMode: String = "dayOfMonth", // dayOfMonth | nthWeekday
    val until: String? = null,
    val count: Int? = null,
)

@Serializable
data class AgendaItem(
    override val id: String,
    override val updatedAt: Long = 0,
    override val deviceId: String = "",
    override val deleted: Boolean = false,
    val date: String,
    val start: String? = null,
    val end: String? = null,
    val title: String,
    val notes: String = "",
    val done: Boolean = false,
    val completedOn: String? = null,
    val rollover: Boolean = true,
    val taskId: String? = null,
    val sortKey: String = "a0",
    val repeat: Repeat? = null,
    override val type: String = RecordType.AGENDA,
) : Rec {
    override fun stamped(updatedAt: Long, deviceId: String) = copy(updatedAt = updatedAt, deviceId = deviceId)
    override fun withDeleted(deleted: Boolean) = copy(deleted = deleted)
}

@Serializable
data class Occurrence(
    override val id: String,
    override val updatedAt: Long = 0,
    override val deviceId: String = "",
    override val deleted: Boolean = false,
    val seriesId: String,
    val originalDate: String,
    val cancelled: Boolean = false,
    val done: Boolean = false,
    val completedOn: String? = null,
    val date: String? = null,
    val start: String? = null,
    val end: String? = null,
    val title: String? = null,
    val notes: String? = null,
    override val type: String = RecordType.OCCURRENCE,
) : Rec {
    override fun stamped(updatedAt: Long, deviceId: String) = copy(updatedAt = updatedAt, deviceId = deviceId)
    override fun withDeleted(deleted: Boolean) = copy(deleted = deleted)
}

@Serializable
data class Habit(
    override val id: String,
    override val updatedAt: Long = 0,
    override val deviceId: String = "",
    override val deleted: Boolean = false,
    val title: String,
    val target: Int = 1,
    val period: String = "week", // week | month
    val archived: Boolean = false,
    val sortKey: String = "a0",
    val createdAt: Long = 0,
    override val type: String = RecordType.HABIT,
) : Rec {
    override fun stamped(updatedAt: Long, deviceId: String) = copy(updatedAt = updatedAt, deviceId = deviceId)
    override fun withDeleted(deleted: Boolean) = copy(deleted = deleted)
}

@Serializable
data class HabitLog(
    override val id: String,
    override val updatedAt: Long = 0,
    override val deviceId: String = "",
    override val deleted: Boolean = false,
    val habitId: String,
    val date: String,
    val note: String = "",
    override val type: String = RecordType.HABIT_LOG,
) : Rec {
    override fun stamped(updatedAt: Long, deviceId: String) = copy(updatedAt = updatedAt, deviceId = deviceId)
    override fun withDeleted(deleted: Boolean) = copy(deleted = deleted)
}

@Serializable
data class Reminder(
    override val id: String,
    override val updatedAt: Long = 0,
    override val deviceId: String = "",
    override val deleted: Boolean = false,
    val itemId: String,
    val offsetMinutes: Int? = null,
    val atTime: String? = null,
    val devices: List<String> = listOf("android", "web"),
    override val type: String = RecordType.REMINDER,
) : Rec {
    override fun stamped(updatedAt: Long, deviceId: String) = copy(updatedAt = updatedAt, deviceId = deviceId)
    override fun withDeleted(deleted: Boolean) = copy(deleted = deleted)
}

@Serializable
data class Setting(
    override val id: String,
    override val updatedAt: Long = 0,
    override val deviceId: String = "",
    override val deleted: Boolean = false,
    val value: JsonElement = JsonNull,
    override val type: String = RecordType.SETTING,
) : Rec {
    override fun stamped(updatedAt: Long, deviceId: String) = copy(updatedAt = updatedAt, deviceId = deviceId)
    override fun withDeleted(deleted: Boolean) = copy(deleted = deleted)
}

/**
 * "1 can ≈ 400 g, 1 ≈ 100 g, bought in cans". `unit`: what it's bought in ("g", "ml", "" = pieces, "can");
 * `base`: g or ml; `each`: how many of those one of each other unit is, or an amount in words ("a bunch").
 */
@Serializable
data class Sizes(val unit: String, val base: String, val each: Map<String, Double> = emptyMap())

/** One thing to buy; the id is the normalised name (`shop:milk`), see Shop.kt. */
@Serializable
data class ShopItem(
    override val id: String,
    override val updatedAt: Long = 0,
    override val deviceId: String = "",
    override val deleted: Boolean = false,
    val title: String,
    val quantity: String = "",
    val aisle: String = "",
    val note: String = "",
    val onList: Boolean = true,
    val inCart: Boolean = false,
    val cartedAt: Long? = null,
    val timesBought: Int = 0,
    val addedAt: Long = 0,
    val createdAt: Long = 0,
    /** at home: "1 kg", "" = some, no amount; null = none */
    val stock: String? = null,
    /** how it's sold: "1 kg", "6"; what the meals need is rounded up to it */
    val pack: String = "",
    /** how much went in the cart */
    val buying: String? = null,
    /** what its other units are worth, so that "2 + 500 g" adds up */
    val sizes: Sizes? = null,
    /** merged into this item (its id): recipes and typed text with this name mean that one */
    val sameAs: String? = null,
    override val type: String = RecordType.SHOP_ITEM,
) : Rec {
    override fun stamped(updatedAt: Long, deviceId: String) = copy(updatedAt = updatedAt, deviceId = deviceId)
    override fun withDeleted(deleted: Boolean) = copy(deleted = deleted)
}

@Serializable
data class Recipe(
    override val id: String,
    override val updatedAt: Long = 0,
    override val deviceId: String = "",
    override val deleted: Boolean = false,
    val title: String,
    /** the meals it suits: breakfast | lunch | dinner */
    val slots: List<String> = emptyList(),
    /** for one dose, one per line, typed like shopping items: "500g flour #baking" */
    val ingredients: String = "",
    val steps: String = "",
    val createdAt: Long = 0,
    override val type: String = RecordType.RECIPE,
) : Rec {
    override fun stamped(updatedAt: Long, deviceId: String) = copy(updatedAt = updatedAt, deviceId = deviceId)
    override fun withDeleted(deleted: Boolean) = copy(deleted = deleted)
}


/** One meal of the plan (`meal:2026-12-21:dinner`); none, or a tombstone, = still empty. See Meals.kt. */
@Serializable
data class Meal(
    override val id: String,
    override val updatedAt: Long = 0,
    override val deviceId: String = "",
    override val deleted: Boolean = false,
    val date: String,
    val slot: String,
    val kind: String = "cook", // cook | leftovers | out
    val recipeId: String? = null,
    val title: String = "",
    val note: String = "",
    /** you picked the recipe yourself: Regenerate keeps it */
    val chosen: Boolean = false,
    /** ticked as cooked: its ingredients are out of what's at home, and it needs nothing more */
    val cooked: Boolean = false,
    /** what it took, by shopping item, to give back when it's unticked */
    val used: Map<String, String> = emptyMap(),
    /** kind cook: how many doses; null = automatic: 1, or 2 once leftovers are planned from it */
    val doses: Int? = null,
    /** kind leftovers: id of the cooked meal; null (older records) = the nearest one before */
    val from: String? = null,
    /** kind cook: you said its leftovers are finished */
    val finished: Boolean = false,
    override val type: String = RecordType.MEAL,
) : Rec {
    override fun stamped(updatedAt: Long, deviceId: String) = copy(updatedAt = updatedAt, deviceId = deviceId)
    override fun withDeleted(deleted: Boolean) = copy(deleted = deleted)
}

fun occurrenceId(seriesId: String, originalDate: String) = "$seriesId:$originalDate"
fun habitLogId(habitId: String, date: String) = "$habitId:$date"

/** Last-write-wins: newer updatedAt wins; ties go to the larger deviceId. */
fun wins(incomingUpdatedAt: Long, incomingDevice: String, stored: Rec?): Boolean {
    if (stored == null) return true
    if (incomingUpdatedAt != stored.updatedAt) return incomingUpdatedAt > stored.updatedAt
    return incomingDevice > stored.deviceId
}

fun wins(incoming: Rec, stored: Rec?) = wins(incoming.updatedAt, incoming.deviceId, stored)
