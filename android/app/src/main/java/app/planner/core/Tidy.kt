package app.planner.core

import kotlinx.serialization.Serializable

/**
 * Tidying the shopping list with the AI in the sync worker: which items to ask about, and what its
 * answers change. The AI picks aisles, says which items are the same thing and what a can or a cup of
 * something weighs; the sums are done here. Port of shared/src/tidy.ts; same cases in TidyTest.
 */
object Tidy {
    /** Items per question. */
    const val MAX = 100

    // ---- what the worker is asked and answers --------------------------------------------

    /** POST /aisles: names, and the aisles in use. */
    @Serializable data class AislesRequest(val items: List<String>, val aisles: List<String>)
    /** Per item, null = not sure. */
    @Serializable data class AislesResponse(val aisles: List<String?>)

    /** POST /review. `units`: besides g and ml ("" = pieces); `size`: its sizes are needed. */
    @Serializable data class ReviewItem(val title: String, val amount: String, val units: List<String>, val pack: String, val size: Boolean)
    @Serializable data class ReviewRequest(val items: List<ReviewItem>)
    /** Sizes, and how it's usually sold: "500 ml", or "". */
    @Serializable data class SizeAnswer(val unit: String, val base: String, val each: Map<String, Double> = emptyMap(), val pack: String = "") {
        val sizes get() = Sizes(unit, base, each)
    }
    /** `sizes`: per item, null = none given; `merge`: positions of the same thing under several names, the one to keep first. */
    @Serializable data class ReviewResponse(val sizes: List<SizeAnswer?>, val merge: List<List<Int>>)

    // ---- aisles ----------------------------------------------------------------------------

    /** Items to buy that have no aisle. */
    fun withoutAisle(items: Map<String, ShopItem>, needs: Map<String, Shop.Ingredient>): List<Shop.Row> =
        Shop.view(items.values, needs).aisles.find { it.name.isEmpty() }?.items.orEmpty().take(MAX)

    /** Sets the aisles that came back, only on items still to buy without one. */
    fun aisleWrites(ids: List<String>, aisles: List<String?>, items: Map<String, ShopItem>, needs: Map<String, Shop.Ingredient>): List<ShopItem> =
        ids.zip(aisles).mapNotNull { (id, aisle) ->
            val r = Shop.row(items[id], needs[id])
            if (aisle.isNullOrEmpty() || r == null || r.item.inCart || r.item.aisle.isNotEmpty()) null else r.item.copy(aisle = aisle)
        }

    // ---- the review: merging and sizes -------------------------------------------------------

    private val KITCHEN = setOf("cup", "tbsp", "tsp")

    /** An item on the list or at home, with the amounts of it there are. */
    private class Candidate(val id: String, val title: String, val amounts: List<String>, val item: ShopItem?, val row: Shop.Row?)

    private fun candidate(id: String, items: Map<String, ShopItem>, needs: Map<String, Shop.Ingredient>): Candidate? {
        val item = items[id]?.takeIf { !it.deleted }
        val row = Shop.row(item, needs[id])
        if (row?.item?.inCart == true || (row == null && item?.stock == null)) return null
        val amounts = listOfNotNull(item?.quantity?.takeIf { item.onList }, needs[id]?.quantity, item?.stock, item?.pack).filter { it.isNotEmpty() }
        return Candidate(id, row?.title ?: item!!.title, amounts, item, row)
    }

    /** Units of these amounts that don't compare with the others yet; empty if they add up. */
    private fun unsized(amounts: List<String>, sizes: Sizes?): List<String> {
        val units = Quantity.units(amounts)
        return if (units.size > 1 || units.firstOrNull() in KITCHEN) units.filter { sizes == null || Quantity.worth(it, sizes) == null } else emptyList()
    }
    private fun onlyKitchen(amounts: List<String>) = Quantity.units(amounts).let { u -> u.isNotEmpty() && u.all { it in KITCHEN } }

    /** `ids`: what the items of the request are, by position. */
    data class Ask(val ids: List<String>, val request: ReviewRequest)

    /** What's to buy and what's at home (not the cart), the list first. */
    fun ask(items: Map<String, ShopItem>, needs: Map<String, Shop.Ingredient>): Ask {
        val listed = Shop.view(items.values, needs).aisles.flatMap { a -> a.items.map { it.id } }
        val all = (listed + items.keys).distinct().mapNotNull { candidate(it, items, needs) }.take(MAX)
        return Ask(all.map { it.id }, ReviewRequest(all.map { c ->
            val sizes = c.item?.sizes
            ReviewItem(
                c.title, c.row?.amount ?: c.item?.stock ?: "",
                Quantity.units(c.amounts).filter { u -> u != "g" && u != "ml" && (sizes == null || Quantity.worth(u, sizes) == null) },
                c.item?.pack ?: "", c.row != null && unsized(c.amounts, sizes).isNotEmpty(),
            )
        }))
    }

    /** One suggestion: items to merge (the first is kept), or one item whose amounts can add up. */
    data class Line(val ids: List<String>, val sizes: Sizes?, val pack: String) {
        /** Keeps another of the names. */
        fun keeping(id: String) = copy(ids = listOf(id) + (ids - id))
    }

    /** What's known about sizes put together: the first says what it's bought in, the others fill in units. */
    private fun join(all: List<Sizes?>): Sizes? {
        val known = all.filterNotNull()
        return known.drop(1).fold(known.firstOrNull() ?: return null) { s, x ->
            if (x.base != s.base) s else s.copy(each = s.each + x.each.filterKeys { Quantity.worth(it, s) == null })
        }
    }

    /** The suggestions in an answer that would change something. `needsOf`: the needs for changed items (merging moves them). */
    fun lines(ask: Ask, answer: ReviewResponse, items: Map<String, ShopItem>, needsOf: (Map<String, ShopItem>) -> Map<String, Shop.Ingredient>): List<Line> {
        val needs = needsOf(items)
        val given = ask.ids.withIndex().associate { (i, id) -> id to answer.sizes.getOrNull(i) }
        val out = ArrayList<Line>()
        val taken = HashSet<String>()
        fun add(ids: List<String>) {
            val cs = ids.map { candidate(it, items, needs) ?: return }
            if (cs.all { it.row == null }) return
            val amounts = cs.flatMap { it.amounts }
            val own = join(cs.map { it.item?.sizes })
            val answers = ids.map { given[it] }
            val wanted = unsized(amounts, own).isNotEmpty()
            val line = Line(
                ids, if (wanted) join(listOf(own) + answers.map { it?.sizes }) else own,
                cs.firstNotNullOfOrNull { it.item?.pack?.ifEmpty { null } }
                    ?: (if (wanted && onlyKitchen(amounts)) answers.firstNotNullOfOrNull { it?.pack?.ifEmpty { null } } else null) ?: "",
            )
            if (ids.size > 1) taken += ids
            else preview(line, items, needsOf).let { if (it == null || it.after == it.before[0].amount) return }
            out += line
        }
        for (group in answer.merge) {
            val ids = group.mapNotNull { ask.ids.getOrNull(it) }.distinct()
            if (ids.size > 1 && ids.none { it in taken }) add(ids)
        }
        ask.ids.forEachIndexed { i, id -> if (id !in taken && ask.request.items[i].size) add(listOf(id)) }
        return out
    }

    /** What to write for a line; null if its items changed too much meanwhile (bought, in the cart, merged). */
    fun writes(line: Line, items: Map<String, ShopItem>, needs: Map<String, Shop.Ingredient>, now: Long): List<ShopItem>? {
        val recs = line.ids.map { id ->
            val c = candidate(id, items, needs) ?: return null
            if (line.ids.size > 1 && c.item?.sameAs?.let { items[it]?.deleted } == false) return null
            c.item ?: ShopItem(id = id, title = c.title, aisle = needs[id]?.aisle ?: "", onList = false, addedAt = now, createdAt = now)
        }
        val main = recs.first()
        if (recs.size == 1) return listOf(main.copy(sizes = line.sizes, pack = line.pack))
        fun first(f: (ShopItem) -> String) = recs.map(f).find { it.isNotEmpty() } ?: ""
        val listed = recs.filter { it.onList }
        val stocks = recs.mapNotNull { it.stock }
        // "some" at home stays "some"
        val stock = if (stocks.isEmpty()) null else if ("" in stocks) "" else Quantity.add(stocks)
        val kept = main.copy(
            sameAs = null, sizes = line.sizes, pack = line.pack,
            aisle = first { it.aisle }, note = first { it.note },
            onList = listed.isNotEmpty(),
            quantity = if (listed.isEmpty()) first { it.quantity } else Quantity.add(listed.map { it.quantity }),
            addedAt = listed.ifEmpty { listOf(main) }.minOf { it.addedAt },
            timesBought = recs.sumOf { it.timesBought },
            stock = if (stock != null && Quantity.units(listOf(stock)).size > 1) Quantity.inBuyUnit(stock, line.sizes, exact = true) else stock,
        )
        return listOf(kept) + recs.drop(1).map {
            it.copy(onList = false, inCart = false, cartedAt = null, buying = null, stock = null, timesBought = 0, sameAs = main.id)
        }
    }

    /** `skipped`: lines whose items changed meanwhile. */
    data class Applied(val writes: List<ShopItem>, val skipped: Int)

    /** All the lines as one change. */
    fun apply(lines: List<Line>, items: Map<String, ShopItem>, needsOf: (Map<String, ShopItem>) -> Map<String, Shop.Ingredient>, now: Long): Applied {
        val after = LinkedHashMap(items)
        val out = LinkedHashMap<String, ShopItem>()
        var skipped = 0
        for (line in lines) {
            val ws = writes(line, after, needsOf(after), now)
            if (ws == null) skipped++
            for (w in ws.orEmpty()) { out[w.id] = w; after[w.id] = w }
        }
        return Applied(out.values.toList(), skipped)
    }

    data class Before(val id: String, val title: String, val amount: String)
    /** `sizes`: "1 can ≈ 400 g", to check and correct. */
    data class Preview(val before: List<Before>, val title: String, val after: String, val sizes: String)

    /** A line as shown: "2 + 500 g" → "6". Null if it can't be applied any more. */
    fun preview(line: Line, items: Map<String, ShopItem>, needsOf: (Map<String, ShopItem>) -> Map<String, Shop.Ingredient>): Preview? {
        val needs = needsOf(items)
        val ws = writes(line, items, needs, 0) ?: return null
        val next = items + ws.associateBy { it.id }
        val kept = line.ids[0]
        return Preview(
            line.ids.map { id ->
                val amount = Shop.row(items[id], needs[id])?.amount ?: "${items[id]?.stock?.ifEmpty { null } ?: "some"} at home"
                Before(id, items[id]?.title ?: needs.getValue(id).title, amount)
            },
            ws[0].title, Shop.row(next[kept], needsOf(next)[kept])?.amount ?: "enough at home", Quantity.describe(line.sizes),
        )
    }
}
