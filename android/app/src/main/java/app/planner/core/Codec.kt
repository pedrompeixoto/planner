package app.planner.core

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull

/**
 * JSON ⇄ records. Writes merge the typed fields over the raw JSON received, so
 * fields added by a newer client survive a round trip through this one.
 */
object Codec {
    fun decode(obj: JsonObject): Rec? = try {
        when (obj["type"]?.jsonPrimitive?.content) {
            RecordType.TASK -> PlannerJson.decodeFromJsonElement(Task.serializer(), obj)
            RecordType.AGENDA -> PlannerJson.decodeFromJsonElement(AgendaItem.serializer(), obj)
            RecordType.OCCURRENCE -> PlannerJson.decodeFromJsonElement(Occurrence.serializer(), obj)
            RecordType.HABIT -> PlannerJson.decodeFromJsonElement(Habit.serializer(), obj)
            RecordType.HABIT_LOG -> PlannerJson.decodeFromJsonElement(HabitLog.serializer(), obj)
            RecordType.REMINDER -> PlannerJson.decodeFromJsonElement(Reminder.serializer(), obj)
            RecordType.SETTING -> PlannerJson.decodeFromJsonElement(Setting.serializer(), obj)
            RecordType.SHOP_ITEM -> PlannerJson.decodeFromJsonElement(ShopItem.serializer(), obj)
            RecordType.RECIPE -> PlannerJson.decodeFromJsonElement(Recipe.serializer(), obj)
            RecordType.MEAL -> PlannerJson.decodeFromJsonElement(Meal.serializer(), obj)
            else -> null
        }
    } catch (e: Exception) {
        null
    }

    fun encode(r: Rec): JsonObject = when (r) {
        is Task -> PlannerJson.encodeToJsonElement(Task.serializer(), r)
        is AgendaItem -> PlannerJson.encodeToJsonElement(AgendaItem.serializer(), r)
        is Occurrence -> PlannerJson.encodeToJsonElement(Occurrence.serializer(), r)
        is Habit -> PlannerJson.encodeToJsonElement(Habit.serializer(), r)
        is HabitLog -> PlannerJson.encodeToJsonElement(HabitLog.serializer(), r)
        is Reminder -> PlannerJson.encodeToJsonElement(Reminder.serializer(), r)
        is Setting -> PlannerJson.encodeToJsonElement(Setting.serializer(), r)
        is ShopItem -> PlannerJson.encodeToJsonElement(ShopItem.serializer(), r)
        is Recipe -> PlannerJson.encodeToJsonElement(Recipe.serializer(), r)
        is Meal -> PlannerJson.encodeToJsonElement(Meal.serializer(), r)
    }.jsonObject

    fun merge(raw: JsonObject?, r: Rec): JsonObject {
        val typed = encode(r)
        if (raw == null) return typed
        return JsonObject(raw + typed)
    }

    /** Envelope check, same rules as the worker. */
    fun isEnvelope(o: JsonObject): Boolean {
        val type = o["type"]?.let { (it as? JsonPrimitive)?.content } ?: return false
        val id = (o["id"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return false
        return type in RecordType.ALL && id.isNotEmpty() && id.length <= 200 &&
            (o["updatedAt"] as? JsonPrimitive)?.longOrNull != null &&
            (o["deviceId"] as? JsonPrimitive)?.isString == true &&
            (o["deleted"] as? JsonPrimitive)?.booleanOrNull != null
    }
}
