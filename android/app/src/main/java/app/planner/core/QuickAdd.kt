package app.planner.core

// Port of web/src/domain/quickadd.ts: '14-15:30 Dentist !r @-15 *mon,wed'.

object QuickAdd {
    private val DAYS = mapOf(
        "mo" to 1, "mon" to 1, "monday" to 1,
        "tu" to 2, "tue" to 2, "tues" to 2, "tuesday" to 2,
        "we" to 3, "wed" to 3, "wednesday" to 3,
        "th" to 4, "thu" to 4, "thur" to 4, "thurs" to 4, "thursday" to 4,
        "fr" to 5, "fri" to 5, "friday" to 5,
        "sa" to 6, "sat" to 6, "saturday" to 6,
        "su" to 7, "sun" to 7, "sunday" to 7,
    )
    private val DAY_NAMES = listOf("", "mon", "tue", "wed", "thu", "fri", "sat", "sun")

    fun parseTime(s: String, allowBare: Boolean = true): String? {
        val m = Regex("^(\\d{1,2})(?::(\\d{2}))?$").find(s.trim()) ?: return null
        val minutesPart = m.groupValues[2]
        if (!allowBare && minutesPart.isEmpty()) return null
        val h = m.groupValues[1].toInt()
        val min = if (minutesPart.isEmpty()) 0 else minutesPart.toInt()
        if (h > 23 || min > 59) return null
        return Dates.fromMinutes(h * 60 + min)
    }

    fun parseTimeRange(s: String, allowBare: Boolean = false): Pair<String, String>? {
        val parts = s.split("-")
        if (parts.size == 1) {
            val st = parseTime(parts[0], allowBare) ?: return null
            return st to Dates.fromMinutes(minOf(Dates.toMinutes(st) + 60, 23 * 60 + 59))
        }
        if (parts.size != 2) return null
        val st = parseTime(parts[0]) ?: return null
        val en = parseTime(parts[1]) ?: return null
        if (Dates.toMinutes(en) <= Dates.toMinutes(st)) return null
        return st to en
    }

    private fun parseDays(s: String): List<Int>? {
        val out = ArrayList<Int>()
        for (p in s.lowercase().split(",")) {
            if (p.isEmpty()) continue
            out.add(DAYS[p] ?: return null)
        }
        return if (out.isEmpty()) null else out.distinct().sorted()
    }

    fun parseRepeat(text: String, start: String): Repeat? {
        val words = text.trim().lowercase().replace(Regex("-nth\\b"), " nth").split(Regex("\\s+")).filter { it.isNotEmpty() }.toMutableList()
        if (words.isEmpty()) return null
        var until: String? = null
        var count: Int? = null
        var i = words.size - 1
        while (i > 0) {
            val w = words[i]
            if (Regex("^x\\d+$").matches(w) && count == null) {
                count = w.drop(1).toInt(); words.removeAt(i)
            } else if (words[i - 1] == "until" && Dates.isLocalDate(w) && until == null) {
                until = w; words.removeAt(i); words.removeAt(i - 1); i--
            }
            i--
        }
        val head = words.firstOrNull() ?: return null
        val rest = words.drop(1)
        val restDays = if (rest.isNotEmpty()) parseDays(rest.joinToString(",")) else null
        val n = Regex("^(\\d+)([dwmy])$").find(head)
        var r: Repeat? = when {
            head == "daily" || head == "day" -> Repeat("daily")
            head == "weekdays" -> Repeat("weekly", weekdays = listOf(1, 2, 3, 4, 5))
            head == "weekends" -> Repeat("weekly", weekdays = listOf(6, 7))
            head == "weekly" || head == "week" -> Repeat("weekly", weekdays = restDays ?: listOf(Dates.weekday(start)))
            head == "monthly" || head == "month" -> Repeat("monthly", monthMode = if (rest.firstOrNull() == "nth") "nthWeekday" else "dayOfMonth")
            head == "yearly" || head == "year" -> Repeat("yearly")
            n != null -> {
                val interval = maxOf(1, n.groupValues[1].toInt())
                val freq = mapOf("d" to "daily", "w" to "weekly", "m" to "monthly", "y" to "yearly")[n.groupValues[2]]!!
                Repeat(
                    freq, interval,
                    weekdays = if (freq == "weekly") restDays ?: listOf(Dates.weekday(start)) else emptyList(),
                    monthMode = if (freq == "monthly" && rest.firstOrNull() == "nth") "nthWeekday" else "dayOfMonth",
                )
            }
            else -> parseDays((listOf(head) + rest).joinToString(","))?.let { Repeat("weekly", weekdays = it) }
        }
        r = r ?: return null
        return r.copy(until = until, count = if (until != null) null else count)
    }

    fun formatRepeat(r: Repeat): String {
        val every = r.interval > 1
        var s = when (r.freq) {
            "daily" -> if (every) "${r.interval}d" else "daily"
            "weekly" -> {
                val days = r.weekdays.joinToString(",") { DAY_NAMES[it] }
                if (!every && r.weekdays == listOf(1, 2, 3, 4, 5)) "weekdays" else if (every) "${r.interval}w $days" else days
            }
            "monthly" -> (if (every) "${r.interval}m" else "monthly") + if (r.monthMode == "nthWeekday") " nth" else ""
            else -> if (every) "${r.interval}y" else "yearly"
        }
        if (r.until != null) s += " until ${r.until}" else if (r.count != null) s += " x${r.count}"
        return s
    }

    data class ReminderSpec(val offsetMinutes: Int?, val atTime: String?)

    fun parseReminder(s: String): ReminderSpec? {
        val t = s.trim()
        if (Regex("^-\\d+$").matches(t)) return ReminderSpec(t.drop(1).toInt(), null)
        if (t == "0") return ReminderSpec(0, null)
        return parseTime(t)?.let { ReminderSpec(null, it) }
    }

    fun formatReminder(offsetMinutes: Int?, atTime: String?): String =
        if (offsetMinutes != null) (if (offsetMinutes == 0) "0" else "-$offsetMinutes") else atTime ?: ""

    data class Parsed(
        val title: String,
        val start: String?,
        val end: String?,
        val rollover: Boolean?,
        val reminder: ReminderSpec?,
        val repeat: Repeat?,
    )

    fun parse(input: String, date: String): Parsed {
        var words = input.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        var start: String? = null
        var end: String? = null
        if (words.size > 1 || (words.size == 1 && (words[0].contains(':') || words[0].contains('-')))) {
            val w0 = words[0]
            val range = parseTimeRange(w0, false)
            if (range != null && (w0.contains(':') || w0.contains('-'))) {
                start = range.first; end = range.second; words = words.drop(1)
            }
        }
        var rollover: Boolean? = null
        var reminder: ReminderSpec? = null
        var repeat: Repeat? = null
        val title = ArrayList<String>()
        var i = 0
        while (i < words.size) {
            val w = words[i]
            when {
                w == "!r" -> rollover = true
                w == "!nr" -> rollover = false
                w.length > 1 && w[0] == '@' && parseReminder(w.drop(1)) != null -> reminder = parseReminder(w.drop(1))
                w.length > 1 && w[0] == '*' -> {
                    var spec = w.drop(1)
                    val next = words.getOrNull(i + 1)
                    if (next != null && Regex("^(\\d+w|weekly)$").matches(spec) && parseDays(next) != null) {
                        spec += " $next"; i++
                    }
                    val r = parseRepeat(spec, date)
                    if (r != null) repeat = r else title.add(w)
                }
                else -> title.add(w)
            }
            i++
        }
        return Parsed(title.joinToString(" "), start, end, rollover, reminder, repeat)
    }

    // ---- live preview while typing (same as web/src/domain/quickadd.ts) ---------------

    private val dayLabels = listOf("", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
    private val unitPlural = mapOf("daily" to "days", "weekly" to "weeks", "monthly" to "months", "yearly" to "years")

    private fun minutesText(m: Int) = when {
        m >= 60 && m % 60 == 0 -> "${m / 60} h"
        m > 60 -> "${m / 60} h ${m % 60} min"
        else -> "$m min"
    }

    /** "every day", "weekdays", "every Mon, Wed", "every 2 weeks on Thu", "monthly until 2027-06-30" */
    fun describeRepeat(r: Repeat): String {
        val days = r.weekdays.joinToString(", ") { dayLabels[it] }
        var s = when {
            r.freq == "weekly" && r.interval == 1 -> when (r.weekdays) {
                listOf(1, 2, 3, 4, 5) -> "weekdays"
                listOf(6, 7) -> "weekends"
                else -> "every $days"
            }
            r.interval == 1 -> mapOf("daily" to "every day", "monthly" to "monthly", "yearly" to "yearly")[r.freq] ?: r.freq
            else -> "every ${r.interval} ${unitPlural[r.freq]}" + if (r.freq == "weekly" && days.isNotEmpty()) " on $days" else ""
        }
        if (r.freq == "monthly" && r.monthMode == "nthWeekday") s += " (same weekday)"
        if (r.until != null) s += " until ${r.until}" else if (r.count != null) s += " ×${r.count}"
        return s
    }

    data class Description(val parts: List<String>, val problems: List<String>)

    /** What the parser understood, in words, for the line above the quick-add field. */
    fun describe(input: String, date: String): Description {
        val q = parse(input, date)
        val parts = ArrayList<String>()
        if (q.start != null) parts.add("🕘 ${q.start}" + (q.end?.let { "–$it" } ?: ""))
        q.reminder?.let { r ->
            parts.add(when {
                r.atTime != null -> "🔔 at ${r.atTime}"
                r.offsetMinutes == 0 -> "🔔 at start"
                else -> "🔔 ${minutesText(r.offsetMinutes!!)} before"
            })
        }
        q.repeat?.let { parts.add("↻ " + describeRepeat(it)) }
        if (q.rollover == true) parts.add("rolls over")
        if (q.rollover == false) parts.add("doesn't roll over")
        val problems = q.title.split(Regex("\\s+")).filter { w ->
            w.length > 1 && (w[0] == '@' || w[0] == '*' || (w[0] == '!' && Regex("^![a-z]+$").matches(w)))
        }.map { "can't read '$it'" }
        return Description(parts, problems)
    }
}
