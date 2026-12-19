package app.planner.core

/** The Today screen's content. Port of shared/src/today.ts; same cases in TodayTest. */
object Today {
    enum class Section { OVERDUE, CARRIED, TASKS }
    data class Task(val inst: Instance, val section: Section)

    data class Model(
        /** timed entries running now (overlaps give several), not done */
        val now: List<Instance>,
        /** the first entry starting after now, not done */
        val next: Instance?,
        /** open tasks: overdue, carried over, today's */
        val tasks: List<Task>,
        /** today's ticked tasks, collapsed under "N done" */
        val doneTasks: List<Task>,
        /** timed entries that haven't ended, minus now / next */
        val later: List<Instance>,
        /** timed entries that have ended */
        val earlier: List<Instance>,
    )

    /** An entry without an end lasts an hour (as drawn on the grid). */
    const val DEFAULT_ENTRY_MINUTES = 60

    fun span(i: Instance): IntRange {
        val s = Dates.toMinutes(i.start!!)
        return s until (i.end?.let(Dates::toMinutes) ?: (s + DEFAULT_ENTRY_MINUTES))
    }

    fun model(v: Agenda.DayView, nowMinute: Int): Model {
        val timed = v.timed.filter { !it.cancelled && it.start != null }
        val now = timed.filter { !it.done && nowMinute in span(it) }
        val next = timed.firstOrNull { !it.done && span(it).first > nowMinute }
        val shown = now.map { it.key }.toSet() + listOfNotNull(next?.key)
        val ended = { i: Instance -> span(i).last + 1 <= nowMinute }
        val all = v.overdue.map { Task(it, Section.OVERDUE) } +
            v.carried.map { Task(it, Section.CARRIED) } +
            v.dayTasks.map { Task(it, Section.TASKS) }
        val live = all.filter { !it.inst.cancelled }
        return Model(
            now = now,
            next = next,
            tasks = live.filter { !it.inst.done },
            doneTasks = live.filter { it.inst.done },
            later = timed.filter { !ended(it) && it.key !in shown },
            earlier = timed.filter { ended(it) && it.key !in shown },
        )
    }

    /** "8 min", "1 h", "1 h 20 min" */
    fun minutesLabel(min: Int): String {
        if (min < 60) return "${maxOf(1, min)} min"
        val h = min / 60
        val m = min % 60
        return if (m > 0) "$h h $m min" else "$h h"
    }
}
