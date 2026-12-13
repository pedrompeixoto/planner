package app.planner.core

// Port of shared/src/agenda.ts: instances and the day view.

data class Instance(
    val key: String,
    val item: AgendaItem,
    val originalDate: String?,
    val occurrence: Occurrence?,
    val date: String,
    val start: String?,
    val end: String?,
    val title: String,
    val notes: String,
    val done: Boolean,
    val completedOn: String?,
    val cancelled: Boolean,
) {
    val isOccurrence get() = originalDate != null
}

typealias OccurrenceIndex = Map<String, List<Occurrence>>

object Agenda {
    fun indexOccurrences(occs: Iterable<Occurrence>): Map<String, List<Occurrence>> {
        val m = HashMap<String, MutableList<Occurrence>>()
        for (o in occs) if (!o.deleted) m.getOrPut(o.seriesId) { ArrayList() }.add(o)
        return m
    }

    fun single(item: AgendaItem) = Instance(
        key = item.id, item = item, originalDate = null, occurrence = null, date = item.date,
        start = item.start, end = item.end, title = item.title, notes = item.notes, done = item.done,
        completedOn = item.completedOn, cancelled = false,
    )

    fun occurrence(series: AgendaItem, originalDate: String, o: Occurrence?): Instance {
        val live = o?.takeIf { !it.deleted }
        val timed = live?.start != null
        return Instance(
            key = occurrenceId(series.id, originalDate), item = series, originalDate = originalDate,
            occurrence = live, date = live?.date ?: originalDate,
            start = if (timed) live!!.start else series.start,
            end = if (timed) live!!.end else series.end,
            title = live?.title ?: series.title, notes = live?.notes ?: series.notes,
            done = live?.done ?: false, completedOn = live?.completedOn, cancelled = live?.cancelled ?: false,
        )
    }

    fun seriesInstances(series: AgendaItem, occs: List<Occurrence>?, from: String, to: String): List<Instance> {
        val repeat = series.repeat ?: return emptyList()
        if (series.deleted) return emptyList()
        val byDate = HashMap<String, Occurrence>()
        occs?.forEach { if (!it.deleted) byDate[it.originalDate] = it }
        val out = ArrayList<Instance>()
        for (d in Recurrence.expand(series.date, repeat, from, to)) {
            val inst = occurrence(series, d, byDate[d])
            if (inst.date in from..to) out.add(inst)
        }
        for (o in byDate.values) {
            val od = o.date ?: continue
            if (od < from || od > to) continue
            if (o.originalDate in from..to) continue
            if (Recurrence.expand(series.date, repeat, o.originalDate, o.originalDate).isEmpty()) continue
            out.add(occurrence(series, o.originalDate, o))
        }
        return out
    }

    fun instancesBetween(items: Iterable<AgendaItem>, occs: OccurrenceIndex, from: String, to: String): List<Instance> {
        val out = ArrayList<Instance>()
        for (item in items) {
            if (item.deleted) continue
            if (item.repeat != null) seriesInstances(item, occs[item.id], from, to).filterTo(out) { !it.cancelled }
            else if (item.date in from..to) out.add(single(item))
        }
        return out
    }

    fun lastMissed(series: AgendaItem, occs: List<Occurrence>?, today: String): Instance? {
        val repeat = series.repeat ?: return null
        if (series.deleted || series.date >= today) return null
        val look = Recurrence.periodDays(repeat) * 2L + 2
        val past = seriesInstances(series, occs, Dates.addDays(today, -look), Dates.addDays(today, -1)).filter { !it.cancelled }
        val latest = past.maxWithOrNull(compareBy<Instance>({ it.date }, { it.originalDate })) ?: return null
        return if (latest.done) null else latest
    }

    data class DayView(
        val timed: List<Instance>,
        val dayTasks: List<Instance>,
        val carried: List<Instance>,
        val overdue: List<Instance>,
    )

    private val byStart = compareBy<Instance>({ it.start ?: "" }, { it.title })
    private val bySort = compareBy<Instance>({ it.item.sortKey }, { it.key })
    private val byDateThenSort = compareBy<Instance>({ it.date }, { it.item.sortKey }, { it.key })

    fun dayView(d: String, today: String, items: Iterable<AgendaItem>, occs: OccurrenceIndex): DayView {
        val timed = ArrayList<Instance>()
        val dayTasks = ArrayList<Instance>()
        val carried = ArrayList<Instance>()
        val overdue = ArrayList<Instance>()
        val isToday = d == today
        val seen = HashSet<String>()
        for (item in items) {
            if (item.deleted) continue
            if (item.repeat == null) {
                val inst = single(item)
                if (item.start != null) {
                    if (item.date == d) timed.add(inst)
                    continue
                }
                if (item.date == d || (item.done && item.completedOn == d)) dayTasks.add(inst)
                else if (isToday && !item.done && item.date < today) (if (item.rollover) carried else overdue).add(inst)
                continue
            }
            val own = occs[item.id]
            var hasToday = false
            for (inst in seriesInstances(item, own, d, d)) {
                if (inst.cancelled) continue
                seen.add(inst.key)
                hasToday = true
                (if (inst.start != null) timed else dayTasks).add(inst)
            }
            if (item.start != null) continue
            for (o in own.orEmpty()) {
                if (!o.done || o.completedOn != d || o.id in seen) continue
                val day = o.date ?: o.originalDate
                val inst = seriesInstances(item, own, day, day).find { it.key == o.id }
                if (inst != null && inst.start == null && !inst.cancelled) {
                    seen.add(inst.key)
                    dayTasks.add(inst)
                }
            }
            if (isToday && !hasToday) {
                val missed = lastMissed(item, own, today)
                if (missed != null && missed.start == null) (if (item.rollover) carried else overdue).add(missed)
            }
        }
        return DayView(timed.sortedWith(byStart), dayTasks.sortedWith(bySort), carried.sortedWith(byDateThenSort), overdue.sortedWith(byDateThenSort))
    }
}
