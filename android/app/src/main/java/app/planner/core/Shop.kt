package app.planner.core

import java.text.Normalizer

/**
 * The shopping list and what's at home. The list is what you added plus what the planned meals need
 * and isn't at home, grouped by aisle, with a cart you tick into in the store. Buying an ingredient of
 * a recipe puts it at home. Every item ever bought is remembered for suggestions. Port of shared/src/shop.ts; same cases in ShopTest.
 */
object Shop {
    /** Longest name kept: the id must stay under the envelope's 200 characters. */
    const val TITLE_MAX = 120

    private val MARKS = Regex("[\\u0300-\\u036f]")
    private val SPACES = Regex("\\s+")

    /** Lowercase, accents and extra spaces removed: "  Crème  Fraîche" → "creme fraiche". */
    fun normalize(s: String): String =
        MARKS.replace(Normalizer.normalize(s, Normalizer.Form.NFD), "").lowercase().replace(SPACES, " ").trim()

    /** Same name → same record, so two devices adding "milk" offline converge on one item. */
    fun id(name: String) = "shop:" + normalize(name).take(TITLE_MAX)

    /**
     * The item an id stands for: itself, or the one it was merged into (`sameAs`). A merge ends when that
     * one is forgotten. Two devices that merged the same two the other way round agree on one of them.
     */
    fun mainId(items: Map<String, ShopItem>, id: String): String {
        val path = arrayListOf(id)
        while (true) {
            val to = items[path.last()]?.takeIf { !it.deleted }?.sameAs?.let { items[it] }?.takeIf { !it.deleted } ?: return path.last()
            val loop = path.indexOf(to.id)
            if (loop >= 0) return path.drop(loop).min()
            path += to.id
        }
    }

    /** The record for a typed name, following merges. */
    fun find(items: Map<String, ShopItem>, name: String): ShopItem? = items[mainId(items, id(name))]

    /** The items merged into this one. */
    fun mergedInto(items: Map<String, ShopItem>, id: String): List<ShopItem> =
        items.values.filter { !it.deleted && it.sameAs == id && it.id != id }.sortedBy { it.title }

    /** Ends a merge: the name is an item of its own again. What was at home stays with the other. */
    fun separate(it: ShopItem) = it.copy(sameAs = null)

    private fun capitalize(s: String) = s.replaceFirstChar { it.uppercase() }

    data class Input(val title: String, val quantity: String?, val aisle: String?)

    private val UNITS = listOf("g", "kg", "mg", "ml", "cl", "dl", "l", "lb", "lbs", "oz", "tbsp", "tsp", "cup", "cups", "x")
    private val QTY = Regex("^(\\d+(?:[.,]\\d+)?)\\s*(${UNITS.joinToString("|")})?\\s+(?=\\S)", RegexOption.IGNORE_CASE)
    private val AISLE = Regex("(?:^|\\s)#([^\\s#]+)")

    /** not the comma of 1,5 */
    private val COMMA = Regex(",(?!\\d)|(?<!\\d),")
    private val COUNTED = Regex("^(\\d+(?:[.,]\\d+)?)(\\s*)(\\p{L}[\\p{L} .]*)?$")
    private val SOME = Regex("^(a|an|half) \\S", RegexOption.IGNORE_CASE)

    /** What stands before a comma, if it's an amount: "500g" → "500 g", "2 cans", "a pinch"; else null. */
    private fun amountOnly(text: String): String? {
        val t = text.trim().replace(SPACES, " ")
        if (SOME.containsMatchIn(t)) return t.lowercase()
        val (n, space, w) = COUNTED.find(t)?.destructured ?: return null
        val words = w.lowercase()
        if (words.isEmpty() || words == "x") return n
        if (words in UNITS) return "$n $words"
        // "7up" is a name, and so is "500 g chicken" in "500 g chicken, diced"
        return if (space.isNotEmpty() && words.substringBefore(' ') !in UNITS) "$n $words" else null
    }

    /** A comma splits amount and name too, with any word for the amount: `2 cans, tomatoes`, `tomatoes, 2 cans`. `2 milk` → Milk ×2; `500g flour` → Flour, "500 g"; `batteries #hardware` → aisle Hardware. */
    fun parse(text: String): Input {
        var s = text.trim()
        var aisle: String? = null
        AISLE.find(s)?.let { a ->
            aisle = capitalize(a.groupValues[1].replace(Regex("[-_]+"), " ").trim())
            s = (s.substring(0, a.range.first) + s.substring(a.range.last + 1)).trim()
        }
        var quantity: String? = null
        val comma = COMMA.find(s)?.range?.first
        val left = comma?.let { s.substring(0, it).trim() } ?: ""
        val right = comma?.let { s.substring(it + 1).trim() } ?: ""
        val before = if (right.isNotEmpty()) amountOnly(left) else null
        val after = if (left.isNotEmpty() && before == null && right.firstOrNull()?.isDigit() == true) amountOnly(right) else null
        if (before != null || after != null) {
            quantity = before ?: after
            s = if (before != null) right else left
        } else QTY.find(s)?.let { q ->
            val unit = q.groups[2]?.value?.lowercase()
            quantity = if (unit != null && unit != "x") "${q.groupValues[1]} $unit" else q.groupValues[1]
            s = s.substring(q.range.last + 1)
        }
        return Input(capitalize(s.replace(SPACES, " ").trim()).take(TITLE_MAX), quantity, aisle)
    }

    /** As typed, or the item's own name if what's typed was merged into it. */
    private fun titleFor(typed: String, known: ShopItem?) = if (known != null && known.id != id(typed)) known.title else typed

    /** The preview line while typing: "🛒 Milk · 2 · Dairy". */
    fun describe(text: String, existing: ShopItem?): String {
        val p = parse(text)
        if (p.title.isEmpty()) return ""
        val known = existing?.takeIf { !it.deleted }
        return listOf("🛒 " + titleFor(p.title, known), p.quantity ?: known?.quantity ?: "", p.aisle ?: known?.aisle ?: "")
            .filter { it.isNotEmpty() }.joinToString(" · ")
    }

    /** Something the planned meals need, in total (Meals.needs). `id` = its shopping item. */
    data class Ingredient(val id: String, val title: String, val quantity: String, val aisle: String)

    /**
     * A line of the list. `item`: the record, made up here (not stored yet) when only the meals want it;
     * `amount`: how much to buy, in whole packs; `missing`: what the meals need that isn't at home, null = nothing.
     */
    data class Row(val item: ShopItem, val amount: String, val missing: String?) {
        val id get() = item.id
        val title get() = item.title
    }
    data class Aisle<T>(val name: String, val items: List<T>)
    data class View(val aisles: List<Aisle<Row>>, val cart: List<Row>, val toBuy: Int)

    /** The line for an item and / or a need; null when there's nothing to buy. */
    fun row(record: ShopItem?, need: Ingredient?): Row? {
        val known = record?.takeIf { !it.deleted }
        val short = need?.let { Quantity.take(known?.stock, it.quantity, known?.sizes).missing }
        val item = known ?: ShopItem(id = (need ?: return null).id, title = need.title, aisle = need.aisle, onList = false)
        if (!item.onList && !item.inCart && short == null) return null
        val missing = short?.let { Quantity.inBuyUnit(it, item.sizes, item.pack) }
        val amount = if (item.inCart) item.buying ?: item.quantity
            else Quantity.add(listOf(
                if (item.onList) Quantity.inBuyUnit(item.quantity, item.sizes, item.pack) else "",
                if (missing == null) "" else Quantity.roundToPack(missing, item.pack, item.sizes),
            ))
        return Row(if (item.aisle.isEmpty() && need != null) item.copy(aisle = need.aisle) else item, amount, missing)
    }

    private fun <T> byAisle(rows: List<T>, order: Comparator<T>, of: (T) -> ShopItem): List<Aisle<T>> =
        rows.groupBy { normalize(of(it).aisle) }.entries
            .sortedWith { a, b -> if (a.key == "") 1 else if (b.key == "") -1 else a.key.compareTo(b.key) }
            .map { (_, g) -> Aisle(of(g.first()).aisle.trim(), g.sortedWith(order)) }

    private val byAdded = compareBy<Row>({ it.item.addedAt }, { it.title })

    /** To buy grouped by aisle (alphabetical, "Other" last, oldest added first), then the cart in order. */
    fun view(items: Collection<ShopItem>, needs: Map<String, Ingredient> = emptyMap()): View {
        val seen = items.mapTo(HashSet()) { it.id }
        val rows = items.mapNotNull { row(it, needs[it.id]) } + needs.values.filter { it.id !in seen }.mapNotNull { row(null, it) }
        val (cart, toBuy) = rows.partition { it.item.inCart }
        return View(byAisle(toBuy, byAdded) { it.item }, cart.sortedWith(compareBy<Row> { it.item.cartedAt ?: 0 }.then(byAdded)), toBuy.size)
    }

    /** Aisles used by any known item, for the aisle picker. */
    fun aisles(items: Collection<ShopItem>): List<String> {
        val seen = LinkedHashMap<String, String>()
        for (it in items) {
            val k = normalize(it.aisle)
            if (!it.deleted && k.isNotEmpty() && k !in seen) seen[k] = it.aisle.trim()
        }
        return seen.entries.sortedBy { it.key }.map { it.value }
    }

    /** Known items not on the list matching what's typed: name prefix, then word prefix; most bought first. */
    fun suggest(items: Collection<ShopItem>, text: String, limit: Int = 5): List<ShopItem> {
        val q = normalize(parse(text).title)
        if (q.isEmpty()) return emptyList()
        return items.mapNotNull { it ->
            if (it.deleted || it.onList || it.sameAs != null) return@mapNotNull null
            val n = normalize(it.title)
            if (n == q) return@mapNotNull null
            val rank = if (n.startsWith(q)) 0 else if (n.split(" ").any { w -> w.startsWith(q) }) 1 else return@mapNotNull null
            rank to it
        }.sortedWith(compareBy<Pair<Int, ShopItem>>({ it.first }, { -it.second.timesBought }, { -it.second.addedAt }, { it.second.title }))
            .take(limit).map { it.second }
    }

    /** `draft` = what to write (null: nothing changes); `already` = it was on the list. */
    data class AddResult(val draft: ShopItem?, val already: Boolean, val id: String)

    /** Puts typed text on the list; `existing` is the record for that name, if any ([find]). */
    fun add(text: String, existing: ShopItem?, now: Long): AddResult {
        val p = parse(text)
        val known = existing?.takeIf { !it.deleted }
        val id = known?.id ?: id(p.title)
        if (p.title.isEmpty()) return AddResult(null, false, id)
        if (known != null && known.onList) {
            val changed = (p.quantity != null && p.quantity != known.quantity) || (p.aisle != null && p.aisle != known.aisle)
            return AddResult(if (changed) known.copy(quantity = p.quantity ?: known.quantity, aisle = p.aisle ?: known.aisle) else null, true, id)
        }
        if (known != null) return AddResult(
            known.copy(title = titleFor(p.title, known), sameAs = null, quantity = p.quantity ?: known.quantity, aisle = p.aisle ?: known.aisle,
                onList = true, inCart = false, cartedAt = null, buying = null, addedAt = now),
            false, id,
        )
        return AddResult(
            ShopItem(id = id, title = p.title, quantity = p.quantity ?: "", aisle = p.aisle ?: "", addedAt = now, createdAt = now),
            false, id,
        )
    }

    /** Into the cart (`buying` = how much) / back on the list. */
    fun toggleCart(it: ShopItem, now: Long, buying: String = it.quantity) =
        if (it.inCart) it.copy(inCart = false, cartedAt = null, buying = null) else it.copy(inCart = true, cartedAt = now, buying = buying)

    /** Off the list without buying it. What the meals need comes back: see [haveAtHome]. */
    fun remove(it: ShopItem) = it.copy(onList = false, inCart = false, cartedAt = null, buying = null)

    /** Off the list because it's there already: what the meals miss is added to what's at home. */
    fun haveAtHome(r: Row) = remove(r.item).copy(stock = if (r.missing == null) r.item.stock else Quantity.restock(r.item.stock, r.missing, r.item.sizes))

    /** Bought: off the list, counted for suggestions, and at home if a recipe uses it (or it's kept there already). */
    fun checkOut(it: ShopItem, ingredients: Set<String>) = remove(it).copy(
        timesBought = it.timesBought + 1,
        stock = if (it.id in ingredients || it.stock != null) Quantity.restock(it.stock, it.buying ?: it.quantity, it.sizes) else null,
    )

    private fun inCart(items: Collection<ShopItem>) = items.filter { !it.deleted && it.inCart }
    /** Everything in the cart is bought. `ingredients` = items your recipes use (Meals.items). */
    fun clearCart(items: Collection<ShopItem>, ingredients: Set<String>) = inCart(items).map { checkOut(it, ingredients) }
    /** The cart empties itself at the end of the day: items ticked before `startOfToday` (epoch ms). */
    fun staleCart(items: Collection<ShopItem>, startOfToday: Long, ingredients: Set<String>) =
        inCart(items).filter { (it.cartedAt ?: 0) < startOfToday }.map { checkOut(it, ingredients) }
    fun uncheckAll(items: Collection<ShopItem>) = inCart(items).map { it.copy(inCart = false, cartedAt = null, buying = null) }

    /** The amount you can edit: in the cart, what you're buying; on the list, what you want besides the meals. */
    fun rowQuantity(r: Row) = if (r.item.inCart) r.item.buying ?: r.item.quantity else if (r.item.onList) r.item.quantity else ""

    fun setRowQuantity(r: Row, quantity: String, now: Long): ShopItem {
        val q = quantity.trim()
        return when {
            r.item.inCart -> r.item.copy(buying = q)
            r.missing == null -> r.item.copy(quantity = q)
            q.isNotEmpty() -> r.item.copy(onList = true, quantity = q, addedAt = if (r.item.onList) r.item.addedAt else now)
            else -> r.item.copy(onList = false)
        }
    }

    // ---- at home -------------------------------------------------------------------

    /** What's at home, by aisle and name. */
    fun home(items: Collection<ShopItem>): List<Aisle<ShopItem>> =
        byAisle(items.filter { !it.deleted && it.stock != null }, compareBy { it.title.lowercase() }) { it }

    /** "1 kg rice" put at home, on top of what's there; without an amount it's just "some". Null if nothing typed. */
    fun addToHome(text: String, existing: ShopItem?, now: Long): ShopItem? {
        val p = parse(text)
        if (p.title.isEmpty()) return null
        val known = existing?.takeIf { !it.deleted } ?: ShopItem(id = id(p.title), title = p.title, onList = false, addedAt = now, createdAt = now)
        return known.copy(
            aisle = p.aisle ?: known.aisle,
            stock = if (p.quantity == null && known.stock != null) known.stock else Quantity.restock(known.stock, p.quantity ?: "", known.sizes),
        )
    }

    /** Corrects the amount at home ("" = some); null = gone, finished or thrown away. */
    fun setStock(it: ShopItem, stock: String?) = it.copy(stock = stock?.let { s -> Quantity.add(listOf(s)) })
    fun setPack(it: ShopItem, pack: String) = it.copy(pack = Quantity.add(listOf(pack)))

    /** Renaming changes the id: the item under its new name + the old one tombstoned; onto a known item, merged. What was merged into it follows. */
    fun rename(it: ShopItem, title: String, items: Map<String, ShopItem>): List<ShopItem> {
        val name = capitalize(title.replace(SPACES, " ").trim()).take(TITLE_MAX)
        if (name.isEmpty()) return emptyList()
        var id = id(name)
        if (id == it.id) return if (name == it.title) emptyList() else listOf(it.copy(title = name))
        // a name merged into another item means that one, unless that's the item being renamed
        mainId(items, id).let { main -> if (main != it.id) id = main }
        val gone = listOf(it.copy(deleted = true)) + mergedInto(items, it.id).filter { x -> x.id != id }.map { x -> x.copy(sameAs = id) }
        val t = items[id]?.takeIf { !it.deleted } ?: return listOf(it.copy(id = id, title = name)) + gone
        val fromIt = it.onList || !t.onList
        return listOf(
            t.copy(
                title = titleFor(name, t),
                sameAs = null,
                sizes = it.sizes ?: t.sizes,
                quantity = it.quantity.ifEmpty { t.quantity },
                aisle = it.aisle.ifEmpty { t.aisle },
                note = it.note.ifEmpty { t.note },
                onList = it.onList || t.onList,
                inCart = if (fromIt) it.inCart else t.inCart,
                cartedAt = if (fromIt) it.cartedAt else t.cartedAt,
                timesBought = it.timesBought + t.timesBought,
                stock = if (it.stock == null) t.stock else if (t.stock == null) it.stock else Quantity.add(listOf(it.stock, t.stock)),
                pack = it.pack.ifEmpty { t.pack },
                buying = if (fromIt) it.buying else t.buying,
                addedAt = if (fromIt) it.addedAt else t.addedAt,
                createdAt = minOf(it.createdAt, t.createdAt),
            ),
        ) + gone
    }
}
