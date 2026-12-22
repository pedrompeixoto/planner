package app.planner.core

import java.time.ZoneId
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class DatesTest {
    @Test fun weekdaysAndWeeks() {
        assertEquals(1, Dates.weekday("2026-12-14"))
        assertEquals(7, Dates.weekday("2026-12-20"))
        assertEquals("2026-12-14", Dates.startOfWeek("2026-12-20"))
        assertEquals("2027-02-28", Dates.addMonths("2027-01-31", 1))
    }

    @Test fun zones() {
        val lisbon = ZoneId.of("Europe/Lisbon")
        assertEquals(java.time.Instant.parse("2026-12-14T09:30:00Z").toEpochMilli(), Dates.zonedToEpoch("2026-12-14", "09:30", lisbon))
        // spring-forward gap → shifted forward; fall-back overlap → earlier
        assertEquals(java.time.Instant.parse("2026-03-29T01:30:00Z").toEpochMilli(), Dates.zonedToEpoch("2026-03-29", "01:30", lisbon))
        assertEquals(java.time.Instant.parse("2026-10-25T00:30:00Z").toEpochMilli(), Dates.zonedToEpoch("2026-10-25", "01:30", lisbon))
    }
}

class SortKeyTest {
    @Test fun appendsStayShort() {
        var k = SortKey.between(null, null)
        assertEquals("a0", k)
        repeat(5000) {
            val n = SortKey.between(k, null)
            assertTrue(n > k); k = n
        }
        assertTrue(k.length <= 4)
    }

    @Test fun prependsAndBetween() {
        var k = "a0"
        repeat(1000) { val n = SortKey.between(null, k); assertTrue(n < k); k = n }
        var a = "a0"
        repeat(200) { val m = SortKey.between(a, "a1"); assertTrue(a < m && m < "a1"); a = m }
        assertThrows(IllegalArgumentException::class.java) { SortKey.between("a1", "a0") }
    }

    @Test fun sameKeysAsTypeScript() {
        // values produced by shared/src/sortkey.ts
        assertEquals("a1", SortKey.between("a0", null))
        assertEquals("Zz", SortKey.between(null, "a0"))
        assertEquals("a0V", SortKey.between("a0", "a1"))
        assertEquals("a0G", SortKey.between("a0", "a0V"))
    }
}

private fun item(id: String, date: String = "2026-12-14", start: String? = null, end: String? = null, rollover: Boolean = true,
                 done: Boolean = false, completedOn: String? = null, repeat: Repeat? = null, title: String = id) =
    AgendaItem(id = id, date = date, start = start, end = end, title = title, rollover = rollover, done = done, completedOn = completedOn, repeat = repeat)

class AgendaTest {
    private val today = "2026-12-14"

    @Test fun dayViewSections() {
        val items = listOf(
            item("meeting", start = "10:00", end = "11:00"),
            item("early", start = "08:00", end = "09:00"),
            item("task"),
            item("oldRoll", date = "2026-12-10"),
            item("oldOver", date = "2026-12-11", rollover = false),
            item("carriedDone", date = "2026-12-10", done = true, completedOn = today),
        )
        val v = Agenda.dayView(today, today, items, emptyMap())
        assertEquals(listOf("early", "meeting"), v.timed.map { it.title })
        assertEquals(setOf("task", "carriedDone"), v.dayTasks.map { it.title }.toSet())
        assertEquals(listOf("oldRoll"), v.carried.map { it.title })
        assertEquals(listOf("oldOver"), v.overdue.map { it.title })
        assertTrue(Agenda.dayView("2026-12-15", today, items, emptyMap()).carried.isEmpty())
    }

    @Test fun missedRecurringTaskCarriesOnce() {
        val trash = item("trash", date = "2026-12-01", repeat = Repeat("weekly", weekdays = listOf(2)))
        assertEquals(listOf("2026-12-08"), Agenda.dayView(today, today, listOf(trash), emptyMap()).carried.map { it.originalDate })
        val daily = item("meds", date = "2026-12-01", rollover = false, repeat = Repeat("daily"))
        val v = Agenda.dayView(today, today, listOf(daily), emptyMap())
        assertTrue(v.overdue.isEmpty())
        assertEquals(listOf(today), v.dayTasks.map { it.originalDate })
    }

    @Test fun overridesAndMoves() {
        val s = item("s", date = "2026-12-07", start = "09:00", end = "09:30", repeat = Repeat("weekly", weekdays = listOf(1, 3)))
        val occs = Agenda.indexOccurrences(listOf(
            Occurrence(id = "s:2026-12-14", seriesId = "s", originalDate = "2026-12-14", start = "10:00", end = "10:30"),
            Occurrence(id = "s:2026-12-16", seriesId = "s", originalDate = "2026-12-16", date = "2026-12-18"),
        ))
        assertEquals("10:00", Agenda.dayView(today, today, listOf(s), occs).timed.single().start)
        assertTrue(Agenda.dayView("2026-12-16", today, listOf(s), occs).timed.isEmpty())
        assertEquals("2026-12-16", Agenda.dayView("2026-12-18", today, listOf(s), occs).timed.single().originalDate)
    }

    @Test fun reminderFireTimes() {
        val z = ZoneId.of("Europe/Lisbon")
        val it1 = item("x", start = "09:30", end = "10:00")
        val r = Reminder(id = "r", itemId = "x", offsetMinutes = 15)
        val from = Dates.zonedToEpoch("2026-12-14", "00:00", z)
        val to = Dates.zonedToEpoch("2026-12-15", "00:00", z)
        assertEquals(listOf(Dates.zonedToEpoch("2026-12-14", "09:15", z)), Reminders.fireTimes(r, it1, null, today, today, from, to, z).map { it.fireAt })
        assertTrue(Reminders.fireTimes(r, it1.copy(done = true), null, today, today, from, to, z).isEmpty())
    }
}

class OpsTest {
    private val weekly = item("s", date = "2026-12-07", start = "09:00", end = "09:30", repeat = Repeat("weekly", weekdays = listOf(1, 3)))

    private class World(recs: List<Rec>) : OpsCtx {
        val m = LinkedHashMap<String, Rec>().apply { recs.forEach { put("${it.type}/${it.id}", it) } }
        var n = 0
        override fun occurrencesOf(seriesId: String) = m.values.filterIsInstance<Occurrence>().filter { !it.deleted && it.seriesId == seriesId }
        override fun remindersOf(itemId: String) = m.values.filterIsInstance<Reminder>().filter { !it.deleted && it.itemId == itemId }
        override fun newId() = "new${++n}"
        fun apply(rs: List<Rec>) = rs.forEach { m["${it.type}/${it.id}"] = it }
        fun range(a: String, b: String) = Agenda.instancesBetween(m.values.filterIsInstance<AgendaItem>(), Agenda.indexOccurrences(m.values.filterIsInstance<Occurrence>()), a, b).sortedBy { it.date }
        fun inst(d: String) = range(d, d).single()
    }

    @Test fun thisFollowingAll() {
        val w = World(listOf(weekly))
        w.apply(AgendaOps.edit(w, w.inst("2026-12-14"), Patch(time = "10:00" to "10:30"), Scope.THIS))
        assertEquals("10:00", w.inst("2026-12-14").start)
        assertEquals("09:00", w.inst("2026-12-16").start)

        w.apply(AgendaOps.edit(w, w.inst("2026-12-16"), Patch(title = "later"), Scope.FOLLOWING))
        assertEquals(listOf("s", "s", "s", "later", "later"), w.range("2026-12-07", "2026-12-21").map { it.title })

        val w2 = World(listOf(weekly))
        w2.apply(AgendaOps.edit(w2, w2.inst("2026-12-14"), Patch(date = "2026-12-15"), Scope.ALL))
        assertEquals(listOf("2026-12-15", "2026-12-17"), w2.range("2026-12-14", "2026-12-20").map { it.date })
    }

    @Test fun deletesAndToggles() {
        val w = World(listOf(weekly))
        w.apply(AgendaOps.delete(w, w.inst("2026-12-14"), Scope.FOLLOWING))
        assertEquals(listOf("2026-12-07", "2026-12-09"), w.range("2026-12-01", "2026-12-31").map { it.date })
        val w2 = World(listOf(weekly))
        w2.apply(AgendaOps.toggle(w2, w2.inst("2026-12-14"), "2026-12-14"))
        assertTrue(w2.inst("2026-12-14").done)
        assertFalse(w2.inst("2026-12-16").done)
    }
}

class QuickAddTest {
    @Test fun parses() {
        val d = "2026-12-14"
        assertEquals(QuickAdd.Parsed("Dentist", null, null, null, null, null), QuickAdd.parse("Dentist", d))
        val p = QuickAdd.parse("14-15:30 Review !nr @-15 *mon,wed", d)
        assertEquals("Review", p.title); assertEquals("14:00", p.start); assertEquals("15:30", p.end)
        assertEquals(false, p.rollover); assertEquals(15, p.reminder!!.offsetMinutes)
        assertEquals(listOf(1, 3), p.repeat!!.weekdays)
        assertEquals("1:1", QuickAdd.parse("1:1 *2w thu", d).title)
        assertEquals(2, QuickAdd.parse("1:1 *2w thu", d).repeat!!.interval)
        assertNull(QuickAdd.parse("2026 plans", d).start)
        for (s in listOf("daily", "weekdays", "mon,wed", "2w thu", "monthly", "monthly nth", "yearly", "3d", "mon until 2027-06-30", "daily x10"))
            assertEquals(s, QuickAdd.formatRepeat(QuickAdd.parseRepeat(s, d)!!))
    }
}

class TreeAndHabitsTest {
    private fun t(id: String, parent: String?, key: String, done: Boolean = false) = Task(id = id, title = id, parentId = parent, sortKey = key, done = done)

    @Test fun tree() {
        val tr = Tree.build(listOf(t("a", null, "a0"), t("a1", "a", "a0"), t("a2", "a", "a1", true), t("b", null, "a1")), emptySet()) { true }
        assertEquals(listOf("a:0", "a1:1", "a2:1", "b:0"), tr.rows.map { "${it.task.id}:${it.depth}" })
        assertEquals(1, tr.rows[0].doneCount)
        assertEquals("a", tr.indent("b")!!.parentId)
        assertNull(tr.outdent("a1")!!.parentId)
        val cyc = Tree.build(listOf(t("p", "q", "a0"), t("q", "p", "a1")), emptySet()) { true }
        assertEquals(2, cyc.rows.size)
    }

    @Test fun habits() {
        val h = Habit(id = "h", title = "Gym", target = 3)
        val dates = setOf("2026-11-30", "2026-12-02", "2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-14")
        assertEquals(1, Habits.countInPeriod("week", dates, "2026-12-20"))
        assertEquals(2, Habits.streak(h, dates, "2026-12-14"))
    }
}

class CodecTest {
    @Test fun keepsUnknownFields() {
        val raw = JsonObject(mapOf(
            "type" to JsonPrimitive("task"), "id" to JsonPrimitive("t"), "updatedAt" to JsonPrimitive(1),
            "deviceId" to JsonPrimitive("web-A"), "deleted" to JsonPrimitive(false), "title" to JsonPrimitive("x"),
            "notes" to JsonPrimitive(""), "parentId" to kotlinx.serialization.json.JsonNull, "done" to JsonPrimitive(false),
            "completedAt" to kotlinx.serialization.json.JsonNull, "sortKey" to JsonPrimitive("a0"),
            "tags" to kotlinx.serialization.json.JsonArray(emptyList()), "createdAt" to JsonPrimitive(0),
            "futureField" to JsonPrimitive("keep me"),
        ))
        assertTrue(Codec.isEnvelope(raw))
        val t = Codec.decode(raw) as Task
        val merged = Codec.merge(raw, t.copy(title = "y"))
        assertEquals("keep me", merged["futureField"]!!.jsonPrimitive.content)
        assertEquals("y", merged["title"]!!.jsonPrimitive.content)
        assertEquals("task", merged.jsonObject["type"]!!.jsonPrimitive.content)
    }

    @Test fun shopItemAsTheWebWritesIt() {
        // the JSON shared/src/shop.ts produces for "2 milk #dairy"
        val raw = PlannerJson.parseToJsonElement(
            """{"type":"shopItem","id":"shop:milk","updatedAt":5,"deviceId":"web-A","deleted":false,"title":"Milk","quantity":"2",
               "aisle":"Dairy","note":"","onList":true,"inCart":true,"cartedAt":4,"timesBought":3,"addedAt":2,"createdAt":1,
               "stock":"","pack":"1 l","buying":"2","sizes":{"unit":"ml","base":"ml","each":{"can":330.0}},"sameAs":null}""",
        ).jsonObject
        assertTrue(Codec.isEnvelope(raw))
        val it = Codec.decode(raw) as ShopItem
        assertEquals(ShopItem(id = "shop:milk", updatedAt = 5, deviceId = "web-A", title = "Milk", quantity = "2", aisle = "Dairy",
            inCart = true, cartedAt = 4, timesBought = 3, addedAt = 2, createdAt = 1, stock = "", pack = "1 l", buying = "2",
            sizes = Sizes("ml", "ml", mapOf("can" to 330.0))), it)
        assertEquals(raw, Codec.encode(it))
    }
}
