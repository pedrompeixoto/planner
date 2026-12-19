package app.planner.core

import java.text.Normalizer

/**
 * The shopping list: one list grouped by aisle, a cart you tick into in the store, and every item
 * ever bought remembered for suggestions. Port of shared/src/shop.ts; same cases in ShopTest.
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

    private fun capitalize(s: String) = s.replaceFirstChar { it.uppercase() }

    data class Input(val title: String, val quantity: String?, val aisle: String?)

    private val UNITS = listOf("g", "kg", "mg", "ml", "cl", "dl", "l", "lb", "lbs", "oz", "tbsp", "tsp", "cup", "cups", "x")
    private val QTY = Regex("^(\\d+(?:[.,]\\d+)?)\\s*(${UNITS.joinToString("|")})?\\s+(?=\\S)", RegexOption.IGNORE_CASE)
    private val AISLE = Regex("(?:^|\\s)#([^\\s#]+)")

    /** `2 milk` → Milk ×2; `500g flour` → Flour, "500 g"; `batteries #hardware` → aisle Hardware. */
    fun parse(text: String): Input {
        var s = text.trim()
        var aisle: String? = null
        AISLE.find(s)?.let { a ->
            aisle = capitalize(a.groupValues[1].replace(Regex("[-_]+"), " ").trim())
            s = (s.substring(0, a.range.first) + s.substring(a.range.last + 1)).trim()
        }
        var quantity: String? = null
        QTY.find(s)?.let { q ->
            val unit = q.groups[2]?.value?.lowercase()
            quantity = if (unit != null && unit != "x") "${q.groupValues[1]} $unit" else q.groupValues[1]
            s = s.substring(q.range.last + 1)
        }
        return Input(capitalize(s.replace(SPACES, " ").trim()).take(TITLE_MAX), quantity, aisle)
    }

    /** The preview line while typing: "🛒 Milk · 2 · Dairy". */
    fun describe(text: String, existing: ShopItem?): String {
        val p = parse(text)
        if (p.title.isEmpty()) return ""
        val known = existing?.takeIf { !it.deleted }
        return listOf("🛒 " + p.title, p.quantity ?: known?.quantity ?: "", p.aisle ?: known?.aisle ?: "")
            .filter { it.isNotEmpty() }.joinToString(" · ")
    }

    fun hasNeeds(it: ShopItem) = it.needs.isNotEmpty()
    /** On the list because you put it there, not only for the meal plan. */
    fun isOwn(it: ShopItem) = it.own || !hasNeeds(it)

    /** How much to buy: what you typed plus what the planned meals need ("2", "700 g", "2 + 500 g"). */
    fun quantity(it: ShopItem): String {
        if (!hasNeeds(it)) return it.quantity
        return Quantity.add(listOf(ownQuantity(it)) + it.needs.toSortedMap().values.map { n -> Quantity.scale(n.quantity, n.doses) })
    }

    /** Your own quantity, to edit it: empty when only the meal plan wants the item. */
    fun ownQuantity(it: ShopItem) = if (isOwn(it)) it.quantity else ""

    /** Sets your own quantity; what the meals need stays on top of it. */
    fun setOwnQuantity(it: ShopItem, quantity: String) = when {
        !hasNeeds(it) -> it.copy(quantity = quantity)
        quantity.isNotEmpty() -> it.copy(quantity = quantity, own = true)
        else -> it.copy(own = false)
    }

    data class Aisle(val name: String, val items: List<ShopItem>)
    data class View(val aisles: List<Aisle>, val cart: List<ShopItem>, val toBuy: Int)

    private val byAdded = compareBy<ShopItem>({ it.addedAt }, { it.title })

    /** To buy grouped by aisle (alphabetical, "Other" last, oldest added first), then the cart in order. */
    fun view(items: Collection<ShopItem>): View {
        val groups = LinkedHashMap<String, Pair<String, MutableList<ShopItem>>>()
        val cart = mutableListOf<ShopItem>()
        for (it in items) {
            if (it.deleted || !it.onList) continue
            if (it.inCart) { cart += it; continue }
            groups.getOrPut(normalize(it.aisle)) { it.aisle.trim() to mutableListOf() }.second += it
        }
        val aisles = groups.entries
            .sortedWith { a, b -> if (a.key == "") 1 else if (b.key == "") -1 else a.key.compareTo(b.key) }
            .map { (_, g) -> Aisle(g.first, g.second.sortedWith(byAdded)) }
        return View(aisles, cart.sortedWith(compareBy<ShopItem> { it.cartedAt ?: 0 }.then(byAdded)), aisles.sumOf { it.items.size })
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
            if (it.deleted || it.onList) return@mapNotNull null
            val n = normalize(it.title)
            if (n == q) return@mapNotNull null
            val rank = if (n.startsWith(q)) 0 else if (n.split(" ").any { w -> w.startsWith(q) }) 1 else return@mapNotNull null
            rank to it
        }.sortedWith(compareBy<Pair<Int, ShopItem>>({ it.first }, { -it.second.timesBought }, { -it.second.addedAt }, { it.second.title }))
            .take(limit).map { it.second }
    }

    /** `draft` = what to write (null: nothing changes); `already` = it was on the list. */
    data class AddResult(val draft: ShopItem?, val already: Boolean, val id: String)

    /** Puts typed text on the list; `existing` is the record at `id(title)`, if any. */
    fun add(text: String, existing: ShopItem?, now: Long): AddResult {
        val p = parse(text)
        val id = id(p.title)
        if (p.title.isEmpty()) return AddResult(null, false, id)
        val known = existing?.takeIf { !it.deleted }
        if (known != null && known.onList) {
            // there only for the meals: now it's yours too, so it stays if the meal changes
            if (!isOwn(known)) return AddResult(known.copy(own = true, quantity = p.quantity ?: "", aisle = p.aisle ?: known.aisle), true, id)
            val changed = (p.quantity != null && p.quantity != known.quantity) || (p.aisle != null && p.aisle != known.aisle)
            return AddResult(if (changed) known.copy(quantity = p.quantity ?: known.quantity, aisle = p.aisle ?: known.aisle) else null, true, id)
        }
        if (known != null) return AddResult(
            known.copy(title = p.title, quantity = p.quantity ?: known.quantity, aisle = p.aisle ?: known.aisle,
                onList = true, inCart = false, cartedAt = null, addedAt = now, needs = emptyMap(), own = true),
            false, id,
        )
        return AddResult(
            ShopItem(id = id, title = p.title, quantity = p.quantity ?: "", aisle = p.aisle ?: "", addedAt = now, createdAt = now),
            false, id,
        )
    }

    fun toggleCart(it: ShopItem, now: Long) = if (it.inCart) it.copy(inCart = false, cartedAt = null) else it.copy(inCart = true, cartedAt = now)
    fun remove(it: ShopItem) = it.copy(onList = false, inCart = false, cartedAt = null, needs = emptyMap(), own = true)
    fun checkOut(it: ShopItem) = it.copy(onList = false, inCart = false, cartedAt = null, timesBought = it.timesBought + 1, needs = emptyMap(), own = true)

    private fun inCart(items: Collection<ShopItem>) = items.filter { !it.deleted && it.onList && it.inCart }
    fun clearCart(items: Collection<ShopItem>) = inCart(items).map(::checkOut)
    /** The cart empties itself at the end of the day: items ticked before `startOfToday` (epoch ms). */
    fun staleCart(items: Collection<ShopItem>, startOfToday: Long) = inCart(items).filter { (it.cartedAt ?: 0) < startOfToday }.map(::checkOut)
    fun uncheckAll(items: Collection<ShopItem>) = inCart(items).map { it.copy(inCart = false, cartedAt = null) }

    /** Renaming changes the id: the item under its new name + the old one tombstoned; onto a known item, merged. */
    fun rename(it: ShopItem, title: String, target: ShopItem?): List<ShopItem> {
        val name = capitalize(title.replace(SPACES, " ").trim()).take(TITLE_MAX)
        if (name.isEmpty()) return emptyList()
        val id = id(name)
        if (id == it.id) return if (name == it.title) emptyList() else listOf(it.copy(title = name))
        val gone = it.copy(deleted = true)
        val t = target?.takeIf { !it.deleted } ?: return listOf(it.copy(id = id, title = name), gone)
        val fromIt = it.onList || !t.onList
        return listOf(
            t.copy(
                title = name,
                quantity = ownQuantity(it).ifEmpty { t.quantity },
                aisle = it.aisle.ifEmpty { t.aisle },
                note = it.note.ifEmpty { t.note },
                onList = it.onList || t.onList,
                inCart = if (fromIt) it.inCart else t.inCart,
                cartedAt = if (fromIt) it.cartedAt else t.cartedAt,
                timesBought = it.timesBought + t.timesBought,
                addedAt = if (fromIt) it.addedAt else t.addedAt,
                createdAt = minOf(it.createdAt, t.createdAt),
                needs = t.needs + it.needs,
                own = (it.onList && isOwn(it)) || (t.onList && isOwn(t)) || !(hasNeeds(it) || hasNeeds(t)),
            ),
            gone,
        )
    }
}
