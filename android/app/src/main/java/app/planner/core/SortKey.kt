package app.planner.core

// Fractional indexing, port of shared/src/sortkey.ts (after rocicorp/fractional-indexing, CC0).

object SortKey {
    private const val DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
    private const val ZERO = '0'
    private val SMALLEST_INT = "A" + "0".repeat(26)

    private fun midpoint(a: String, b: String?): String {
        require(b == null || a < b) { "sortKey: $a >= $b" }
        require(!a.endsWith(ZERO) && !(b?.endsWith(ZERO) ?: false)) { "sortKey: trailing zero" }
        if (b != null) {
            var n = 0
            while ((a.getOrNull(n) ?: ZERO) == b.getOrNull(n)) n++
            if (n > 0) return b.substring(0, n) + midpoint(a.drop(n), b.drop(n))
        }
        val digitA = if (a.isNotEmpty()) DIGITS.indexOf(a[0]) else 0
        val digitB = if (b != null) DIGITS.indexOf(b[0]) else DIGITS.length
        if (digitB - digitA > 1) return DIGITS[Math.round(0.5 * (digitA + digitB)).toInt()].toString()
        if (b != null && b.length > 1) return b.substring(0, 1)
        return DIGITS[digitA] + midpoint(a.drop(1), null)
    }

    private fun integerLength(head: Char): Int = when (head) {
        in 'a'..'z' -> head - 'a' + 2
        in 'A'..'Z' -> 'Z' - head + 2
        else -> throw IllegalArgumentException("sortKey: bad head $head")
    }

    private fun integerPart(key: String): String {
        val len = integerLength(key[0])
        require(len <= key.length) { "sortKey: bad key $key" }
        return key.substring(0, len)
    }

    private fun increment(x: String): String? {
        val head = x[0]
        val digs = x.drop(1).toCharArray()
        var carry = true
        var i = digs.size - 1
        while (carry && i >= 0) {
            val d = DIGITS.indexOf(digs[i]) + 1
            if (d == DIGITS.length) digs[i] = ZERO else {
                digs[i] = DIGITS[d]; carry = false
            }
            i--
        }
        if (!carry) return head + String(digs)
        if (head == 'Z') return "a$ZERO"
        if (head == 'z') return null
        val h = head + 1
        val list = digs.toMutableList()
        if (h > 'a') list.add(ZERO) else list.removeAt(list.size - 1)
        return h + list.joinToString("")
    }

    private fun decrement(x: String): String? {
        val head = x[0]
        val digs = x.drop(1).toCharArray()
        val top = DIGITS.last()
        var borrow = true
        var i = digs.size - 1
        while (borrow && i >= 0) {
            val d = DIGITS.indexOf(digs[i]) - 1
            if (d == -1) digs[i] = top else {
                digs[i] = DIGITS[d]; borrow = false
            }
            i--
        }
        if (!borrow) return head + String(digs)
        if (head == 'a') return "Z$top"
        if (head == 'A') return null
        val h = head - 1
        val list = digs.toMutableList()
        if (h < 'Z') list.add(top) else list.removeAt(list.size - 1)
        return h + list.joinToString("")
    }

    /** A key strictly between a and b (null = open end). */
    fun between(a: String?, b: String?): String {
        if (a != null && b != null && a >= b) throw IllegalArgumentException("sortKey: $a >= $b")
        if (a == null) {
            if (b == null) return "a$ZERO"
            val ib = integerPart(b)
            val fb = b.drop(ib.length)
            if (ib == SMALLEST_INT) return ib + midpoint("", fb)
            if (ib < b) return ib
            return decrement(ib) ?: throw IllegalStateException("sortKey: cannot decrement")
        }
        if (b == null) {
            val ia = integerPart(a)
            return increment(ia) ?: (ia + midpoint(a.drop(ia.length), null))
        }
        val ia = integerPart(a)
        val ib = integerPart(b)
        if (ia == ib) return ia + midpoint(a.drop(ia.length), b.drop(ib.length))
        val r = increment(ia) ?: throw IllegalStateException("sortKey: cannot increment")
        return if (r < b) r else ia + midpoint(a.drop(ia.length), null)
    }

    /** Tolerates equal neighbours (two devices inserting at the same spot). */
    fun safeBetween(a: String?, b: String?): String =
        if (a != null && b != null && a >= b) between(a, null) else between(a, b)
}
