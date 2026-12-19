package app.planner.core

import java.math.BigDecimal
import kotlin.math.ceil
import kotlin.math.min

/**
 * Amounts of things to buy and things at home: "2", "500 g", "1,5 l". Adds, multiplies and subtracts
 * them; the same family of units adds up (g/kg, ml/l). Port of shared/src/quantity.ts.
 */
object Quantity {
    /** unit → the unit amounts are added in, and how many of those it is */
    private val UNIT = mapOf(
        "" to ("" to 1.0),
        "mg" to ("g" to 0.001), "g" to ("g" to 1.0), "kg" to ("g" to 1000.0),
        "ml" to ("ml" to 1.0), "cl" to ("ml" to 10.0), "dl" to ("ml" to 100.0), "l" to ("ml" to 1000.0),
        "lb" to ("lb" to 1.0), "lbs" to ("lb" to 1.0), "oz" to ("oz" to 1.0),
        "tbsp" to ("tbsp" to 1.0), "tsp" to ("tsp" to 1.0), "cup" to ("cup" to 1.0), "cups" to ("cup" to 1.0),
    )
    /** From 1000 on, shown in the bigger unit. */
    private val BIG = mapOf("g" to "kg", "ml" to "l")
    /** Spoons in ml, to take them out of a bottle. */
    private val SPOON = mapOf("tbsp" to 15.0, "tsp" to 5.0)
    private const val SEP = " + "
    private val AMOUNT = Regex("^(\\d+(?:[.,]\\d+)?)\\s*(\\p{L}[\\p{L} .]*)?$")
    /** Units amounts are added in; any other word is counted as it is: "2 cans". */
    private val BASES = UNIT.values.map { it.first }.toSet()
    private val ES = Regex("(ch|sh|x|ss)es$")
    private fun singular(w: String) = if (ES.containsMatchIn(w)) w.dropLast(2) else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w.dropLast(1) else w
    private fun plural(w: String) = w + if (listOf("ch", "sh", "x", "ss").any { w.endsWith(it) }) "es" else "s"
    /** Less than this is nothing (rounding). */
    private const val NOTHING = 0.005

    /** `sums`: per unit; `texts`: what isn't a number with a unit; `order`: true to unit / false to text, as they appear. */
    private class Amounts {
        val sums = LinkedHashMap<String, Double>()
        val order = ArrayList<Pair<Boolean, String>>()
        var comma = false
        /** counted words written in the plural: "cans" → can */
        val plurals = HashSet<String>()
        val hasText get() = order.any { !it.first }
        val hasSpoons get() = sums.keys.any { it in SPOON }
        val onlySpoons get() = sums.isNotEmpty() && sums.keys.all { it in SPOON }
    }

    private fun read(quantities: List<String>, spoonsAsMl: Boolean = false): Amounts {
        val a = Amounts()
        for (part in quantities.flatMap { it.split(SEP) }) {
            val t = part.trim()
            if (t.isEmpty()) continue
            val m = AMOUNT.find(t)
            val word = m?.groupValues?.get(2)?.lowercase()?.trim() ?: ""
            var unit = m?.let { UNIT[word] ?: (singular(word) to 1.0) }
            if (unit != null && unit.first != word && unit.first !in BASES) a.plurals += unit.first
            if (unit == null) {
                if (false to t !in a.order) a.order += false to t
                continue
            }
            if (spoonsAsMl) SPOON[unit.first]?.let { unit = "ml" to it }
            val (name, size) = unit!!
            if (',' in m!!.groupValues[1]) a.comma = true
            if (name !in a.sums) a.order += true to name
            a.sums[name] = (a.sums[name] ?: 0.0) + m.groupValues[1].replace(',', '.').toDouble() * size
        }
        return a
    }

    private fun decimals(n: Long, places: Int) = BigDecimal.valueOf(n, places).stripTrailingZeros().toPlainString()
    fun round2(n: Double): String = decimals(Math.round(n * 100), 2)

    private fun format(n: Double, unit: String, comma: Boolean, plurals: Set<String>): String {
        val big = BIG[unit].takeIf { n >= 1000 }
        val s = (if (big != null) decimals(Math.round(n), 3) else round2(n)).let { if (comma) it.replace('.', ',') else it }
        val u = big ?: if (n > 1 && unit in plurals) plural(unit) else unit
        return if (u.isEmpty()) s else "$s $u"
    }

    private fun show(a: Amounts, comma: Boolean = a.comma, plurals: Set<String> = a.plurals) =
        a.order.joinToString(SEP) { (isUnit, k) -> if (isUnit) format(a.sums.getValue(k), k, comma, plurals) else k }

    private fun ofSums(sums: List<Pair<String, Double>>, comma: Boolean, plurals: Set<String>) =
        sums.filter { it.second >= NOTHING }.joinToString(SEP) { (u, n) -> format(n, u, comma, plurals) }

    /** 200 g + 300 g → "500 g"; amounts that don't add up stay apart: "2 + 500 g". Text is kept as it is. */
    fun add(quantities: List<String>): String = show(read(quantities))

    /** An amount `times` over: "500 g" × 2 → "1 kg". */
    fun scale(quantity: String, times: Int): String = if (times == 1) quantity else add(List(maxOf(0, times)) { quantity })

    /**
     * `left`: still at home, null = nothing. `missing`: not covered, null = all there, "" = it's needed,
     * no amount given.
     */
    data class Taken(val left: String?, val used: String, val missing: String?)

    /**
     * Takes `want` out of what's at home (`have`: null = none, "" or text = some, amount unknown, which
     * covers anything). Units that can't be compared stay missing, except spoons: any amount covers them.
     */
    fun take(have: String?, want: String): Taken {
        if (have == null) return Taken(null, "", want)
        var h = read(listOf(have))
        var w = read(listOf(want))
        if (h.hasText || h.sums.isEmpty() || w.sums.isEmpty()) return Taken(have, "", null)
        if (("ml" in h.sums && w.hasSpoons) || ("ml" in w.sums && h.hasSpoons) || (h.hasSpoons && w.hasSpoons)) {
            h = read(listOf(have), true)
            w = read(listOf(want), true)
        }
        val comma = h.comma || w.comma
        val plurals = h.plurals + w.plurals
        val used = ArrayList<Pair<String, Double>>()
        val missing = ArrayList<Pair<String, Double>>()
        for ((unit, n) in w.sums) {
            val there = h.sums[unit]
            if (there == null) {
                if (unit !in SPOON) missing += unit to n
                continue
            }
            val took = min(there, n)
            h.sums[unit] = there - took
            used += unit to took
            missing += unit to n - took
        }
        return Taken(ofSums(h.sums.toList(), comma, plurals).ifEmpty { null }, ofSums(used, comma, plurals), ofSums(missing, comma, plurals).ifEmpty { null })
    }

    /** What to buy for what's missing: whole packs ("300 g" in packs of "1 kg" → "1 kg"), whole pieces. */
    fun roundToPack(missing: String, pack: String): String {
        if (missing.isBlank()) return pack
        val p = read(listOf(pack))
        var m = read(listOf(missing))
        if ("ml" in p.sums && m.hasSpoons) m = read(listOf(missing), true)
        val size = p.sums.entries.singleOrNull()?.takeIf { !p.hasText }
        for ((unit, n) in m.sums.toList()) {
            val one = if (size != null && size.key == unit && size.value > 0) size.value else if (unit.isEmpty() || unit !in BASES) 1.0 else continue
            m.sums[unit] = ceil(n / one - 1e-9) * one
        }
        return show(m, m.comma || p.comma, m.plurals + p.plurals)
    }

    /** What's at home after adding `amount`. No amount, or only spoons of it: just "some". */
    fun restock(have: String?, amount: String): String {
        val a = read(listOf(amount))
        if (a.order.isEmpty() || a.onlySpoons) return if (!have.isNullOrEmpty() && a.onlySpoons && read(listOf(have)).sums.isNotEmpty()) have else ""
        return add(listOf(have ?: "", amount))
    }
}
