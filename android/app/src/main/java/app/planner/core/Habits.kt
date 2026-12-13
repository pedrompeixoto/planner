package app.planner.core

object Habits {
    fun periodStart(period: String, d: String) = if (period == "week") Dates.startOfWeek(d) else Dates.startOfMonth(d)
    fun nextPeriod(period: String, start: String) = if (period == "week") Dates.addDays(start, 7) else Dates.addMonths(start, 1)
    fun prevPeriod(period: String, start: String) = if (period == "week") Dates.addDays(start, -7) else Dates.addMonths(start, -1)

    fun countInPeriod(period: String, dates: Set<String>, d: String): Int {
        val from = periodStart(period, d)
        val to = nextPeriod(period, from)
        return dates.count { it >= from && it < to }
    }

    /** Consecutive met periods ending with the last finished one; the current one adds if met. */
    fun streak(h: Habit, dates: Set<String>, today: String): Int {
        if (dates.isEmpty()) return 0
        val counts = HashMap<String, Int>()
        var earliest: String? = null
        for (x in dates) {
            val p = periodStart(h.period, x)
            counts[p] = (counts[p] ?: 0) + 1
            if (earliest == null || p < earliest) earliest = p
        }
        val current = periodStart(h.period, today)
        var n = if ((counts[current] ?: 0) >= h.target) 1 else 0
        var p = prevPeriod(h.period, current)
        while (p >= earliest!!) {
            if ((counts[p] ?: 0) >= h.target) n++ else break
            p = prevPeriod(h.period, p)
        }
        return n
    }
}
