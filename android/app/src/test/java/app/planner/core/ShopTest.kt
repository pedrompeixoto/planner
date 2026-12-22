package app.planner.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Same cases as shared/test/shop.test.ts */
class ShopTest {
    private fun shop(title: String, onList: Boolean = true, aisle: String = "", quantity: String = "", note: String = "",
                     inCart: Boolean = false, cartedAt: Long? = null, timesBought: Int = 0, addedAt: Long = 1, deleted: Boolean = false) =
        ShopItem(id = Shop.id(title), title = title, onList = onList, aisle = aisle, quantity = quantity, note = note, inCart = inCart,
            cartedAt = cartedAt, timesBought = timesBought, addedAt = addedAt, createdAt = 1, deleted = deleted)
    private fun titles(xs: List<ShopItem>) = xs.map { it.title }

    @Test fun parse() {
        val cases = listOf(
            Triple("milk", "Milk", null to null),
            Triple("2 milk", "Milk", "2" to null),
            Triple("500g flour", "Flour", "500 g" to null),
            Triple("500 G flour", "Flour", "500 g" to null),
            Triple("1,5 l water", "Water", "1,5 l" to null),
            Triple("3x eggs", "Eggs", "3" to null),
            Triple("batteries AA #hardware", "Batteries AA", null to "Hardware"),
            Triple("#frozen-food 2 peas", "Peas", "2" to "Frozen food"),
            Triple("7up", "7up", null to null),
            Triple("  greek   yogurt ", "Greek yogurt", null to null),
            Triple("2", "2", null to null),
            Triple("500g, flour", "Flour", "500 g" to null),
            Triple("1,5 l, water", "Water", "1,5 l" to null),
            Triple("2,milk", "Milk", "2" to null),
            Triple("2 cans, peeled  tomatoes #tins", "Peeled tomatoes", "2 cans" to "Tins"),
            Triple("a pinch, salt", "Salt", "a pinch" to null),
            Triple("Tomatoes, 2 Cans", "Tomatoes", "2 cans" to null),
            Triple("flour,500g", "Flour", "500 g" to null),
            Triple("chicken, diced", "Chicken, diced", null to null),
            Triple("500 g chicken, diced", "Chicken, diced", "500 g" to null),
            Triple("7up, lemon", "7up, lemon", null to null),
            Triple("milk,", "Milk,", null to null),
        )
        for ((text, title, qa) in cases) assertEquals(text, Shop.Input(title, qa.first, qa.second), Shop.parse(text))
    }

    @Test fun ids() {
        assertEquals("creme fraiche", Shop.normalize("  Crème  Fraîche "))
        assertEquals(Shop.id("creme FRAICHE"), Shop.id("Crème fraîche"))
        assertEquals("shop:milk", Shop.id("Milk"))
        assertTrue(Shop.id("x".repeat(500)).length <= 200)
    }

    private val listItems = listOf(
        shop("Milk", aisle = "Dairy", addedAt = 3),
        shop("Bananas", aisle = "Produce", addedAt = 1),
        shop("Yogurt", aisle = "dairy", addedAt = 2),
        shop("Batteries", addedAt = 1),
        shop("Bread", inCart = true, cartedAt = 20),
        shop("Eggs", inCart = true, cartedAt = 10),
        shop("Salt", onList = false),
        shop("Gone", deleted = true),
    )

    @Test fun viewGroupsByAisle() {
        val v = Shop.view(listItems)
        assertEquals(listOf("Dairy", "Produce", ""), v.aisles.map { it.name })
        assertEquals(listOf("Yogurt", "Milk"), v.aisles[0].items.map { it.title })
        assertEquals(listOf("Eggs", "Bread"), v.cart.map { it.title })
        assertEquals(4, v.toBuy)
        assertEquals(listOf("Dairy", "Produce"), Shop.aisles(listItems))
    }

    private val known = listOf(
        shop("Milk", onList = false, timesBought = 2),
        shop("Mints", onList = false, timesBought = 9),
        shop("Oat milk", onList = false, timesBought = 20),
        shop("Mince", onList = true),
        shop("Mixed nuts", onList = false, deleted = true),
    )

    @Test fun suggestions() {
        assertEquals(listOf("Mints", "Milk", "Oat milk"), titles(Shop.suggest(known, "mi")))
        assertEquals(listOf("Milk", "Oat milk"), titles(Shop.suggest(known, "2 mil #x")))
        assertEquals(listOf("Oat milk"), titles(Shop.suggest(known, "milk")))
        assertEquals(emptyList<ShopItem>(), Shop.suggest(known, "  "))
    }

    @Test fun addNew() {
        val r = Shop.add("2 milk #dairy", null, 50)
        assertFalse(r.already)
        val d = r.draft!!
        assertEquals("shop:milk", d.id); assertEquals("Milk", d.title); assertEquals("2", d.quantity); assertEquals("Dairy", d.aisle)
        assertTrue(d.onList); assertEquals(50L, d.addedAt); assertEquals(0, d.timesBought)
    }

    @Test fun addKnownComesBack() {
        val k = shop("Milk", onList = false, aisle = "Dairy", quantity = "2", note = "lactose-free", timesBought = 4)
        val d = Shop.add("milk", k, 50).draft!!
        assertTrue(d.onList); assertEquals("Dairy", d.aisle); assertEquals("2", d.quantity); assertEquals("lactose-free", d.note)
        assertEquals(4, d.timesBought); assertEquals(50L, d.addedAt)
        assertEquals("3", Shop.add("3 milk", k, 50).draft!!.quantity)
    }

    @Test fun addAlreadyOnList() {
        val on = shop("Milk", quantity = "1")
        val r = Shop.add("milk", on, 50)
        assertTrue(r.already); assertNull(r.draft)
        val r2 = Shop.add("2 milk", on, 50)
        assertTrue(r2.already); assertEquals("2", r2.draft!!.quantity); assertEquals(1L, r2.draft!!.addedAt)
    }

    @Test fun addForgottenStartsFresh() {
        val d = Shop.add("milk", shop("Milk", deleted = true, onList = false, timesBought = 7, aisle = "Dairy"), 50).draft!!
        assertFalse(d.deleted); assertEquals(0, d.timesBought); assertEquals("", d.aisle)
        assertNull(Shop.add("  #dairy ", null, 50).draft)
    }

    @Test fun cart() {
        val a = shop("Milk")
        val c = Shop.toggleCart(a, 9)
        assertTrue(c.inCart); assertEquals(9L, c.cartedAt)
        val back = Shop.toggleCart(c, 10)
        assertFalse(back.inCart); assertNull(back.cartedAt)

        val cleared = Shop.clearCart(listOf(shop("Milk", inCart = true, cartedAt = 5, timesBought = 1), shop("Eggs")), emptySet())
        assertEquals(1, cleared.size)
        assertFalse(cleared[0].onList); assertFalse(cleared[0].inCart); assertEquals(2, cleared[0].timesBought)

        assertEquals(listOf("Old"), titles(Shop.staleCart(listOf(shop("Old", inCart = true, cartedAt = 99), shop("New", inCart = true, cartedAt = 100)), 100, emptySet())))
        val un = Shop.uncheckAll(listOf(shop("Milk", inCart = true, cartedAt = 5))).single()
        assertFalse(un.inCart); assertNull(un.cartedAt); assertTrue(un.onList)
    }

    @Test fun rename() {
        val a = shop("Milk")
        assertEquals(listOf(a.copy(title = "MILK")), Shop.rename(a, "MILK", emptyMap()))
        assertEquals(emptyList<ShopItem>(), Shop.rename(a, "Milk", emptyMap()))

        val b = shop("Milk", aisle = "Dairy", timesBought = 3)
        val (n, old) = Shop.rename(b, "oat milk", emptyMap())
        assertEquals("shop:oat milk", n.id); assertEquals("Oat milk", n.title); assertEquals("Dairy", n.aisle); assertEquals(3, n.timesBought)
        assertFalse(n.deleted); assertEquals("shop:milk", old.id); assertTrue(old.deleted)

        val m = Shop.rename(shop("Milk", quantity = "2", timesBought = 3), "Oat milk", listOf(shop("Oat milk", onList = false, aisle = "Dairy", timesBought = 4)).associateBy { it.id })[0]
        assertEquals("shop:oat milk", m.id); assertTrue(m.onList); assertEquals("2", m.quantity); assertEquals("Dairy", m.aisle); assertEquals(7, m.timesBought)
    }

    @Test fun describe() {
        assertEquals("🛒 Milk · 2 · Dairy", Shop.describe("2 milk #dairy", null))
        assertEquals("🛒 Milk · 1 l · Dairy", Shop.describe("milk", shop("Milk", aisle = "Dairy", quantity = "1 l")))
        assertEquals("", Shop.describe("", null))
    }
}
