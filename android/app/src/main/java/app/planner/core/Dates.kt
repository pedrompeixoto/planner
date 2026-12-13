package app.planner.core

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.YearMonth
import java.time.temporal.TemporalAdjusters

// Local dates are 'YYYY-MM-DD' strings and times 'HH:MM', like the web client.

object Dates {
    fun parse(d: String): LocalDate = LocalDate.parse(d)
    fun fmt(d: LocalDate): String = d.toString()
    fun toDay(d: String): Long = parse(d).toEpochDay()
    fun fromDay(n: Long): String = LocalDate.ofEpochDay(n).toString()
    fun addDays(d: String, n: Long): String = parse(d).plusDays(n).toString()
    fun diffDays(a: String, b: String): Long = toDay(a) - toDay(b)

    /** 1 = Monday … 7 = Sunday */
    fun weekday(d: String): Int = parse(d).dayOfWeek.value
    fun startOfWeek(d: String): String = parse(d).with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)).toString()
    fun startOfMonth(d: String): String = d.substring(0, 8) + "01"
    fun daysInMonth(y: Int, m: Int): Int = YearMonth.of(y, m).lengthOfMonth()
    fun isLeap(y: Int): Boolean = java.time.Year.isLeap(y.toLong())
    fun ymd(y: Int, m: Int, d: Int): String = LocalDate.of(y, m, d).toString()
    fun addMonths(d: String, n: Long): String = parse(d).plusMonths(n).toString()

    fun today(zone: ZoneId = ZoneId.systemDefault(), nowMs: Long = System.currentTimeMillis()): String =
        java.time.Instant.ofEpochMilli(nowMs).atZone(zone).toLocalDate().toString()

    fun toMinutes(t: String): Int = t.substring(0, 2).toInt() * 60 + t.substring(3, 5).toInt()
    fun fromMinutes(min: Int): String {
        val m = min.coerceIn(0, 24 * 60 - 1)
        return "%02d:%02d".format(m / 60, m % 60)
    }

    fun isLocalTime(s: String): Boolean = Regex("^([01]\\d|2[0-3]):[0-5]\\d$").matches(s)
    fun isLocalDate(s: String): Boolean = Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(s) &&
        runCatching { parse(s).toString() == s }.getOrDefault(false)

    /**
     * Epoch ms of a wall-clock date + time in `zone`. java.time resolves gaps by shifting
     * forward by the gap and overlaps to the earlier offset — same as the web client.
     */
    fun zonedToEpoch(date: String, time: String, zone: ZoneId): Long =
        LocalDateTime.of(parse(date), LocalTime.parse(time)).atZone(zone).toInstant().toEpochMilli()
}
