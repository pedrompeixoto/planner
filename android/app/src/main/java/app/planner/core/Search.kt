package app.planner.core

import java.text.Normalizer

/**
 * Search for the Android Todo and Agenda screens (plans/android-search-and-delete-confirm.md).
 * Title and notes, case- and accent-insensitive, every word must match.
 */
object Search {
    private val marks = Regex("\\p{Mn}+")
    private val spaces = Regex("\\s+")

    fun normalize(s: String): String = marks.replace(Normalizer.normalize(s, Normalizer.Form.NFD), "").lowercase()

    fun words(query: String): List<String> = normalize(query).split(spaces).filter { it.isNotEmpty() }

    /** Every word appears in the title or the notes. No words → no match. */
    fun matches(words: List<String>, title: String, notes: String): Boolean {
        if (words.isEmpty()) return false
        val hay = normalize(title) + "\n" + normalize(notes)
        return words.all { it in hay }
    }

    // ---- Todo: the tree filtered in place -----------------------------------------------

    data class TodoResult(
        /** matches and their ancestors, in tree order (open before done among siblings), all unfolded */
        val rows: List<Row>,
        /** ids that match themselves (the rest are ancestors, shown dimmed) */
        val matched: Set<String>,
    )

    /** `tree` must be built with every task visible and nothing folded. */
    fun todo(tree: Tree, query: String): TodoResult {
        val w = words(query)
        val matched = HashSet<String>()
        for (t in tree.byId.values) if (matches(w, t.title, t.notes)) matched.add(t.id)
        val keep = HashSet<String>(matched)
        for (id in matched) {
            var p = tree.parentOf[id]
            while (!p.isNullOrEmpty() && keep.add(p)) p = tree.parentOf[p]
        }
        val rows = ArrayList<Row>()
        fun walk(parent: String, depth: Int) {
            val kids = tree.children[parent].orEmpty().filter { it.id in keep }.sortedBy { it.done } // stable: keeps sortKey order
            for (t in kids) {
                val all = tree.children[t.id].orEmpty()
                rows.add(Row(t, depth, all.size, all.count { it.done }, folded = false))
                walk(t.id, depth + 1)
            }
        }
        walk("", 0)
        return TodoResult(rows, matched)
    }

    // ---- Agenda: entries across all dates ----------------------------------------------

    data class AgendaHit(val instance: Instance, val repeating: Boolean)

    data class AgendaResult(val hits: List<AgendaHit>, val total: Int)

    /**
     * Upcoming (date ≥ today) nearest first, then past most recent first. A matching series shows
     * once, at its next date (or its last one if it has ended); an occurrence renamed on its own
     * shows as its own result.
     */
    fun agenda(items: Iterable<AgendaItem>, occs: OccurrenceIndex, query: String, today: String, limit: Int = 50): AgendaResult {
        val w = words(query)
        if (w.isEmpty()) return AgendaResult(emptyList(), 0)
        val out = ArrayList<AgendaHit>()
        for (item in items) {
            if (item.deleted) continue
            if (item.repeat == null) {
                if (matches(w, item.title, item.notes)) out.add(AgendaHit(Agenda.single(item), false))
                continue
            }
            val own = occs[item.id]
            if (matches(w, item.title, item.notes)) representative(item, own, today)?.let { out.add(AgendaHit(it, true)) }
            for (o in own.orEmpty()) {
                if (o.deleted || o.cancelled || o.title == null) continue
                val inst = Agenda.occurrence(item, o.originalDate, o)
                if (matches(w, inst.title, inst.notes)) out.add(AgendaHit(inst, true))
            }
        }
        val (upcoming, past) = out.partition { it.instance.date >= today }
        val sorted = upcoming.sortedWith(compareBy({ it.instance.date }, { it.instance.start ?: "" })) +
            past.sortedWith(compareByDescending<AgendaHit> { it.instance.date }.thenByDescending { it.instance.start ?: "" })
        return AgendaResult(sorted.take(limit), sorted.size)
    }

    /** The next occurrence from today (within ~13 months), else the latest past one. */
    private fun representative(series: AgendaItem, occs: List<Occurrence>?, today: String): Instance? {
        val ahead = Agenda.seriesInstances(series, occs, today, Dates.addDays(today, 400))
            .filter { !it.cancelled }.minByOrNull { it.date }
        if (ahead != null) return ahead
        val from = maxOf(series.date, Dates.addDays(today, -800))
        return Agenda.seriesInstances(series, occs, from, Dates.addDays(today, -1))
            .filter { !it.cancelled }.maxByOrNull { it.date }
    }
}
