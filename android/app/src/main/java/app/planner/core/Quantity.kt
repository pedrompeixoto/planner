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
    /** Worth the same for anything, so never asked or stored. */
    private val KNOWN = mapOf("g" to mapOf("lb" to 453.6, "oz" to 28.35), "ml" to SPOON + ("cup" to 240.0))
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
        var order = ArrayList<Pair<Boolean, String>>()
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

    // ---- sizes: what a can, a cup or a piece of something is worth -----------------------

    /** How many g or ml one of a unit is; null = not known. */
    fun worth(unit: String, s: Sizes): Double? = if (unit == s.base) 1.0 else s.each[unit] ?: KNOWN[s.base]?.get(unit)

    /** The units of some amounts ("cans" → can, "kg" → g), and amounts in words as they are, lowercase. */
    fun units(quantities: List<String>): List<String> = read(quantities).order.map { it.second.lowercase() }.distinct()

    private fun counted(unit: String) = unit.isEmpty() || unit !in BASES

    /** What it's bought in: the unit of its pack if that's comparable. */
    private fun buyUnit(s: Sizes, pack: String): String {
        val p = read(listOf(pack))
        val unit = p.sums.keys.singleOrNull()?.takeIf { !p.hasText && worth(it, s) != null }
        return unit ?: if (worth(s.unit, s) != null) s.unit else s.base
    }

    /**
     * An amount in the unit it's bought in, rounded up unless `exact`: "2 + 500 g" → "6". What has no
     * known size stays apart, and without sizes the amount is as it was.
     */
    fun inBuyUnit(quantity: String, s: Sizes?, pack: String = "", exact: Boolean = false): String {
        if (s == null) return quantity
        val a = read(listOf(quantity))
        val unit = buyUnit(s, pack)
        val (known, rest) = a.order.partition { worth(it.second.lowercase(), s) != null }
        if (known.isEmpty() || known.singleOrNull() == true to unit) return quantity
        val total = known.sumOf { (isUnit, k) -> (if (isUnit) a.sums.getValue(k) else 1.0) * worth(k.lowercase(), s)!! } / worth(unit, s)!!
        if (unit !in a.sums && unit !in BASES) a.plurals += unit
        for ((isUnit, k) in known) if (isUnit) a.sums.remove(k)
        a.sums[unit] = if (!exact && (counted(unit) || unit == s.base)) ceil(total - 1e-6) else total
        a.order = ArrayList(listOf(true to unit) + rest)
        return show(a)
    }

    private val IN_WORDS = Regex("^(a|an|half) \\S")

    /** "1 ≈ 125 g, 1 cup ≈ 120 g" */
    fun describe(s: Sizes?): String = s?.each?.entries?.joinToString(", ") { (unit, n) ->
        "${if (IN_WORDS.containsMatchIn(unit)) unit else "1 $unit".trim()} ≈ ${round2(n)} ${s.base}"
    } ?: ""

    private val SIZE = Regex("^(.*?)\\s*[≈=~:]\\s*(\\d+(?:[.,]\\d+)?)\\s*(kg|g|ml|l)$", RegexOption.IGNORE_CASE)
    private val ONE_OR_WORD = Regex("^1(?![\\d.,/])|^\\p{L}")

    /** What was read: `ok` = false if it can't be; no `sizes` = nothing typed. */
    data class Read(val ok: Boolean, val sizes: Sizes?)

    /** Reads what [describe] writes ("=" is fine too). */
    fun parseSizes(text: String, was: Sizes?): Read {
        val bad = Read(false, null)
        val parts = text.split(Regex("[,;](?!\\d)")).map { it.trim() }.filter { it.isNotEmpty() }
        if (parts.isEmpty()) return Read(true, null)
        val each = LinkedHashMap<String, Double>()
        val bases = HashSet<String>()
        for (p in parts) {
            val (left, n, unit) = SIZE.find(p)?.destructured ?: return bad
            val (base, times) = UNIT.getValue(unit.lowercase())
            val value = n.replace(',', '.').toDouble() * times
            val word = left.lowercase().replace(Regex("\\s+"), " ").trim()
            if (value == 0.0 || !(IN_WORDS.containsMatchIn(word) || ONE_OR_WORD.containsMatchIn(word))) return bad
            val name = word.replace(Regex("^1\\s*"), "")
            each[if (IN_WORDS.containsMatchIn(word)) word else UNIT[name]?.first ?: singular(name)] = value
            bases += base
        }
        val base = bases.singleOrNull()?.takeIf { it !in each } ?: return bad
        val s = Sizes(was?.unit ?: base, base, each)
        return Read(true, if (worth(s.unit, s) != null) s else s.copy(unit = base))
    }

    /** An amount `times` over: "500 g" × 2 → "1 kg". */
    fun scale(quantity: String, times: Int): String = if (times == 1) quantity else add(List(maxOf(0, times)) { quantity })

    /**
     * `left`: still at home, null = nothing. `missing`: not covered, null = all there, "" = it's needed,
     * no amount given.
     */
    data class Taken(val left: String?, val used: String, val missing: String?)

    /**
     * Takes `want` out of what's at home (`have`: null = none, "" or text = some, amount unknown, which
     * covers anything). Units that can't be compared, also not by `sizes`, stay missing, except spoons:
     * any amount covers them.
     */
    fun take(have: String?, want: String, sizes: Sizes? = null): Taken {
        if (have == null) return Taken(null, "", want)
        fun size(unit: String) = sizes?.let { worth(unit, it) }
        /** amounts in words with a known size count as that much */
        fun amounts(q: String, spoonsAsMl: Boolean = false) = read(listOf(q), spoonsAsMl).also { a ->
            for ((isUnit, t) in a.order.toList()) {
                val n = (if (isUnit) null else size(t.lowercase())) ?: continue
                a.sums[sizes!!.base] = (a.sums[sizes.base] ?: 0.0) + n
                a.order.remove(false to t)
            }
        }
        var h = amounts(have)
        var w = amounts(want)
        if (h.hasText || h.sums.isEmpty() || w.sums.isEmpty()) return Taken(have, "", null)
        if (("ml" in h.sums && w.hasSpoons) || ("ml" in w.sums && h.hasSpoons) || (h.hasSpoons && w.hasSpoons)) {
            h = amounts(have, true)
            w = amounts(want, true)
        }
        val comma = h.comma || w.comma
        val plurals = h.plurals + w.plurals
        val used = LinkedHashMap<String, Double>()
        val missing = LinkedHashMap<String, Double>()
        val compared = HashSet<String>()
        /** takes up to `n` of `unit` out of the `from` at home; returns what's still wanted */
        fun takeOut(unit: String, n: Double, from: String, rate: Double): Double {
            val there = h.sums.getValue(from)
            val took = min(there, n * rate)
            h.sums[from] = there - took
            used[from] = (used[from] ?: 0.0) + took
            compared += unit
            return n - took / rate
        }
        // the same unit first, so that "2 + 500 g" at home gives the pieces for pieces
        for ((unit, n) in w.sums) missing[unit] = if (unit in h.sums) takeOut(unit, n, unit, 1.0) else n
        for (unit in missing.keys.toList()) {
            val one = size(unit) ?: continue
            for (from in h.sums.keys.toList()) {
                if (from != unit) size(from)?.let { missing[unit] = takeOut(unit, missing.getValue(unit), from, one / it) }
            }
        }
        missing.keys.removeAll { it in SPOON && it !in compared }
        return Taken(ofSums(h.sums.toList(), comma, plurals).ifEmpty { null }, ofSums(used.toList(), comma, plurals), ofSums(missing.toList(), comma, plurals).ifEmpty { null })
    }

    /** What to buy for what's missing: whole packs ("300 g" in packs of "1 kg" → "1 kg"), whole pieces. */
    fun roundToPack(needed: String, pack: String, sizes: Sizes? = null): String {
        if (needed.isBlank()) return pack
        val missing = inBuyUnit(needed, sizes, pack)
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
    fun restock(have: String?, amount: String, sizes: Sizes? = null): String {
        val a = read(listOf(amount))
        if (a.order.isEmpty() || a.onlySpoons) return if (!have.isNullOrEmpty() && a.onlySpoons && read(listOf(have)).sums.isNotEmpty()) have else ""
        val sum = add(listOf(have ?: "", amount))
        return if (units(listOf(sum)).size > 1) inBuyUnit(sum, sizes, exact = true) else sum
    }
}
