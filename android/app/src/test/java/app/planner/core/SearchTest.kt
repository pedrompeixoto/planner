package app.planner.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SearchTest {
    private val today = "2026-12-14"

    @Test fun matching() {
        val w = Search.words("Tiles  KITCHEN")
        assertTrue(Search.matches(w, "Pick kitchen tiles", ""))
        assertTrue(Search.matches(w, "Pick tiles", "for the kitchen"))
        assertFalse(Search.matches(w, "Pick tiles", ""))
        assertTrue(Search.matches(Search.words("cafe"), "Café com a Ana", ""))
        assertTrue(Search.matches(Search.words("CAFÉ"), "cafe", ""))
        assertFalse(Search.matches(Search.words("  "), "anything", ""))
    }

    private fun t(id: String, parent: String?, key: String, title: String = id, done: Boolean = false) =
        Task(id = id, title = title, parentId = parent, sortKey = key, done = done)

    @Test fun todoKeepsAncestorsOpenFirst() {
        val tasks = listOf(
            t("home", null, "a0", "Home renovation"),
            t("tiles", "home", "a0", "Pick tiles", done = true),
            t("paint", "home", "a1", "Paint tiles bathroom"),
            t("other", null, "a1", "Other"),
            t("gone", null, "a2", "Old tiles").copy(deleted = true),
        )
        val r = Search.todo(Tree.build(tasks, emptySet()) { true }, "tiles")
        assertEquals(listOf("home:0", "paint:1", "tiles:1"), r.rows.map { "${it.task.id}:${it.depth}" })
        assertEquals(setOf("tiles", "paint"), r.matched)
        assertTrue(Search.todo(Tree.build(tasks, emptySet()) { true }, "").rows.isEmpty())
    }

    private fun a(id: String, date: String, title: String, repeat: Repeat? = null, start: String? = null) =
        AgendaItem(id = id, date = date, title = title, repeat = repeat, start = start, end = start?.let { "23:00" })

    @Test fun agendaOrderAndSeries() {
        val items = listOf(
            a("past1", "2026-11-01", "Dentist cleaning"),
            a("past2", "2026-12-01", "Dentist checkup"),
            a("next", "2027-01-10", "Dentist again"),
            a("soon", "2026-12-20", "Dentist", start = "15:00"),
            a("weekly", "2026-11-02", "Dentist series", Repeat("weekly", weekdays = listOf(1))),
            a("gone", "2026-12-15", "Dentist").copy(deleted = true),
            a("other", "2026-12-15", "Gym"),
        )
        val renamed = Occurrence(id = "gym2:2026-12-21", seriesId = "gym2", originalDate = "2026-12-21", title = "Dentist instead")
        val gym2 = a("gym2", "2026-12-07", "Gym", Repeat("weekly", weekdays = listOf(1)))
        val r = Search.agenda(items + gym2, Agenda.indexOccurrences(listOf(renamed)), "dentist", today)
        // series once, at its next date (today is a Monday); renamed occurrence on its own
        assertEquals(
            listOf("weekly@2026-12-14", "soon@2026-12-20", "gym2@2026-12-21", "next@2027-01-10", "past2@2026-12-01", "past1@2026-11-01"),
            r.hits.map { "${it.instance.item.id}@${it.instance.date}" },
        )
        assertEquals(6, r.total)
        assertEquals(2, Search.agenda(items, emptyMap(), "dentist", today, limit = 2).hits.size)
    }

    @Test fun endedSeriesShowsLastDate() {
        val s = a("s", "2026-10-05", "Physio", Repeat("weekly", weekdays = listOf(1), until = "2026-11-30"))
        assertEquals("2026-11-30", Search.agenda(listOf(s), emptyMap(), "physio", today).hits.single().instance.date)
    }
}
