package app.planner.core

import java.math.BigDecimal

/**
 * Amounts on the shopping list: "2", "500 g", "1,5 l". Adds and multiplies them; the same family of
 * units adds up (g/kg, ml/l). Port of shared/src/quantity.ts.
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
    private const val SEP = " + "
    private val AMOUNT = Regex("^(\\d+(?:[.,]\\d+)?)\\s*([a-z]*)$", RegexOption.IGNORE_CASE)

    fun round2(n: Double): String =
        BigDecimal.valueOf(Math.round(n * 100)).movePointLeft(2).stripTrailingZeros().toPlainString()

    private fun format(n: Double, unit: String, comma: Boolean): String {
        val big = BIG[unit].takeIf { n >= 1000 }
        val s = round2(if (big != null) n / 1000 else n).let { if (comma) it.replace('.', ',') else it }
        val u = big ?: unit
        return if (u.isEmpty()) s else "$s $u"
    }

    /** 200 g + 300 g → "500 g"; amounts that don't add up stay apart: "2 + 500 g". Text is kept as it is. */
    fun add(quantities: List<String>): String {
        // a unit → its sum, or a text → null, as they first appear
        val parts = LinkedHashMap<Pair<Boolean, String>, Double?>()
        var comma = false
        for (part in quantities.flatMap { it.split(SEP) }) {
            val t = part.trim()
            if (t.isEmpty()) continue
            val m = AMOUNT.find(t)
            val unit = m?.let { UNIT[it.groupValues[2].lowercase()] }
            if (unit == null) { parts[false to t] = null; continue }
            if (',' in m.groupValues[1]) comma = true
            val k = true to unit.first
            parts[k] = (parts[k] ?: 0.0) + m.groupValues[1].replace(',', '.').toDouble() * unit.second
        }
        return parts.entries.joinToString(SEP) { (k, n) -> if (n != null) format(n, k.second, comma) else k.second }
    }

    /** An amount `times` over: "500 g" × 2 → "1 kg". */
    fun scale(quantity: String, times: Int): String = if (times == 1) quantity else add(List(maxOf(0, times)) { quantity })
}
