package app.planner.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Same cases as shared/test/today.test.ts */
class TodayTest {
    private val today = "2026-12-14"
    private var n = 0
    private fun item(title: String, start: String? = null, end: String? = null, date: String = today, sortKey: String = "a0",
                     rollover: Boolean = true, done: Boolean = false) =
        AgendaItem(id = "i${n++}", date = date, title = title, start = start, end = end, sortKey = sortKey, rollover = rollover,
            done = done, completedOn = if (done) today else null)
    private fun m(s: String) = Dates.toMinutes(s)
    private fun titles(xs: List<Instance>) = xs.map { it.title }

    private val v = Agenda.dayView(today, today, listOf(
        item("standup", "09:30", "09:45"),
        item("review", "11:00", "12:00"),
        item("lunch", "13:00", "14:00"),
        item("no end", "18:00"),
        item("send invoice", sortKey = "a1"),
        item("dry cleaning", sortKey = "a2", done = true),
        item("plants", date = "2026-12-12"),
        item("call bank", date = "2026-12-11", rollover = false),
    ), emptyMap())

    @Test fun runningIsNowFollowingIsNext() {
        val t = Today.model(v, m("09:38"))
        assertEquals(listOf("standup"), titles(t.now))
        assertEquals("review", t.next?.title)
        assertEquals(listOf("lunch", "no end"), titles(t.later))
        assertTrue(t.earlier.isEmpty())
    }

    @Test fun betweenEntries() {
        val t = Today.model(v, m("10:00"))
        assertTrue(t.now.isEmpty())
        assertEquals("review", t.next?.title)
        assertEquals(listOf("standup"), titles(t.earlier))
        assertEquals(listOf("lunch", "no end"), titles(t.later))
    }

    @Test fun backToBack() {
        val b = Agenda.dayView(today, today, listOf(item("a", "10:00", "11:00"), item("b", "11:00", "12:00")), emptyMap())
        val t = Today.model(b, m("11:00"))
        assertEquals(listOf("b"), titles(t.now))
        assertNull(t.next)
        assertEquals(listOf("a"), titles(t.earlier))
    }

    @Test fun noEndLastsAnHour() {
        assertEquals(listOf("no end"), titles(Today.model(v, m("18:59")).now))
        assertTrue(Today.model(v, m("19:00")).now.isEmpty())
    }

    @Test fun afterTheLastEntry() {
        val t = Today.model(v, m("20:00"))
        assertTrue(t.now.isEmpty() && t.later.isEmpty())
        assertNull(t.next)
        assertEquals(listOf("standup", "review", "lunch", "no end"), titles(t.earlier))
    }

    @Test fun tickedEntryIsNotNowOrNext() {
        val d = Agenda.dayView(today, today, listOf(item("a", "10:00", "11:00", done = true), item("b", "12:00", "13:00")), emptyMap())
        val t = Today.model(d, m("10:30"))
        assertTrue(t.now.isEmpty())
        assertEquals("b", t.next?.title)
        assertEquals(listOf("a"), titles(t.later))
    }

    @Test fun tasksInOrder() {
        val t = Today.model(v, m("09:00"))
        assertEquals(listOf("OVERDUE:call bank", "CARRIED:plants", "TASKS:send invoice"), t.tasks.map { "${it.section}:${it.inst.title}" })
        assertEquals(listOf("dry cleaning"), t.doneTasks.map { it.inst.title })
    }

    @Test fun empty() {
        val t = Today.model(Agenda.dayView(today, today, emptyList(), emptyMap()), m("09:00"))
        assertTrue(t.now.isEmpty() && t.later.isEmpty() && t.earlier.isEmpty() && t.tasks.isEmpty())
        assertNull(t.next)
    }

    @Test fun minutesLabel() {
        assertEquals(listOf("1 min", "8 min", "1 h", "1 h 20 min", "2 h 5 min"), listOf(0, 8, 60, 80, 125).map(Today::minutesLabel))
    }
}
