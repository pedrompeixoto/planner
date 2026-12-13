package app.planner.core

import kotlin.math.floor
import kotlin.math.max

// Port of shared/src/recurrence.ts, checked against spec/recurrence-cases.json.

object Recurrence {
    fun normalize(start: String, r: Repeat): Repeat {
        val wds = if (r.freq == "weekly") r.weekdays.filter { it in 1..7 }.distinct().sorted() else emptyList()
        return r.copy(
            interval = max(1, r.interval),
            weekdays = if (r.freq == "weekly" && wds.isEmpty()) listOf(Dates.weekday(start)) else wds,
        )
    }

    /** 1–4, or -1 for "last" (the start is the last such weekday of its month). */
    fun nthOfMonth(start: String): Int {
        val d = Dates.parse(start)
        if (d.dayOfMonth + 7 > d.lengthOfMonth()) return -1
        return (d.dayOfMonth + 6) / 7
    }

    private fun nthWeekdayOfMonth(y: Int, m: Int, wd: Int, nth: Int): String? {
        val dim = Dates.daysInMonth(y, m)
        if (nth == -1) {
            val last = Dates.ymd(y, m, dim)
            return Dates.addDays(last, -(((Dates.weekday(last) - wd + 7) % 7).toLong()))
        }
        val first = Dates.ymd(y, m, 1)
        val day = 1 + ((wd - Dates.weekday(first) + 7) % 7) + (nth - 1) * 7
        return if (day <= dim) Dates.ymd(y, m, day) else null
    }

    private fun ym(start: String, k: Int, interval: Int): Pair<Int, Int> {
        val d = Dates.parse(start)
        val total = d.year * 12 + (d.monthValue - 1) + k * interval
        return Pair(Math.floorDiv(total, 12), Math.floorMod(total, 12) + 1)
    }

    private fun periodDates(start: String, r: Repeat, k: Int): List<String> {
        val d = Dates.parse(start)
        return when (r.freq) {
            "daily" -> listOf(Dates.addDays(start, k.toLong() * r.interval))
            "weekly" -> {
                val monday = Dates.toDay(Dates.startOfWeek(start)) + 7L * k * r.interval
                r.weekdays.map { Dates.fromDay(monday + it - 1) }
            }
            "monthly" -> {
                val (ny, nm) = ym(start, k, r.interval)
                if (r.monthMode == "nthWeekday") {
                    listOfNotNull(nthWeekdayOfMonth(ny, nm, Dates.weekday(start), nthOfMonth(start)))
                } else if (d.dayOfMonth <= Dates.daysInMonth(ny, nm)) listOf(Dates.ymd(ny, nm, d.dayOfMonth))
                else emptyList()
            }
            "yearly" -> {
                val ny = d.year + k * r.interval
                if (d.monthValue == 2 && d.dayOfMonth == 29 && !Dates.isLeap(ny)) listOf(Dates.ymd(ny, 2, 28))
                else listOf(Dates.ymd(ny, d.monthValue, d.dayOfMonth))
            }
            else -> emptyList()
        }
    }

    private fun periodFloor(start: String, r: Repeat, k: Int): String = when (r.freq) {
        "daily" -> Dates.addDays(start, k.toLong() * r.interval)
        "weekly" -> Dates.addDays(Dates.startOfWeek(start), 7L * k * r.interval)
        "monthly" -> ym(start, k, r.interval).let { (y, m) -> Dates.ymd(y, m, 1) }
        "yearly" -> Dates.ymd(Dates.parse(start).year + k * r.interval, 1, 1)
        else -> "9999-12-31"
    }

    private fun periodNear(start: String, r: Repeat, from: String): Int {
        if (from <= start) return 0
        val s = Dates.parse(start)
        val f = Dates.parse(from)
        val k: Double = when (r.freq) {
            "daily" -> Dates.diffDays(from, start).toDouble() / r.interval
            "weekly" -> Dates.diffDays(Dates.startOfWeek(from), Dates.startOfWeek(start)) / 7.0 / r.interval
            "monthly" -> ((f.year * 12 + f.monthValue) - (s.year * 12 + s.monthValue)).toDouble() / r.interval
            "yearly" -> (f.year - s.year).toDouble() / r.interval
            else -> 0.0
        }
        return max(0, floor(k).toInt() - 1)
    }

    /** Dates the rule produces within [from, to], inclusive, in order. */
    fun expand(start: String, repeat: Repeat, from: String, to: String): List<String> {
        val r = normalize(start, repeat)
        val out = ArrayList<String>()
        if (to < from || to < start) return out
        if (r.freq !in setOf("daily", "weekly", "monthly", "yearly")) return out
        val last = if (r.until != null && r.until < to) r.until else to
        val count = r.count?.takeIf { it > 0 }
        var seen = 0
        var k = if (count == null) periodNear(start, r, from) else 0
        while (true) {
            if (periodFloor(start, r, k) > last) break
            for (date in periodDates(start, r, k)) {
                if (date < start) continue
                if (date > last) return out
                seen++
                if (date >= from) out.add(date)
                if (count != null && seen >= count) return out
            }
            k++
        }
        return out
    }

    fun occursOn(start: String, repeat: Repeat, date: String) = expand(start, repeat, date, date).size == 1

    fun periodDays(r: Repeat): Int {
        val i = max(1, r.interval)
        return when (r.freq) {
            "daily" -> i
            "weekly" -> 7 * i
            "monthly" -> 31 * i
            else -> 366 * i
        }
    }
}
