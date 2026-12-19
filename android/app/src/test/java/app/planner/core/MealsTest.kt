package app.planner.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Same cases as shared/test/meals.test.ts */
class MealsTest {
    private val mon = "2026-12-21"
    private val tue = "2026-12-22"
    private val today = "2026-12-19"
    private fun recipe(id: String, vararg slots: String, ingredients: String = "") =
        Recipe(id = id, title = id.uppercase(), slots = slots.toList(), ingredients = ingredients, createdAt = 1)
    private fun many(n: Int, prefix: String, vararg slots: String) = (0 until n).map { recipe(prefix + it.toString().padStart(2, '0'), *slots) }
    private fun cook(date: String, slot: String, r: String) = Meals.new(date, slot).copy(recipeId = r, title = r.uppercase())
    private fun mark(date: String, slot: String, kind: String, note: String = "") = Meals.new(date, slot).copy(kind = kind, note = note)
    private fun map(ms: List<Meal>) = ms.associateBy { it.id }
    private fun gen(meals: Map<String, Meal>, rs: List<Recipe>, seed: String = "s", today: String = this.today, days: Int = 14, replace: Boolean = false) =
        Meals.generate(meals, rs, mon, today, seed, days, replace)

    @Test fun quantities() {
        val cases = listOf(
            listOf("200 g", "300 g") to "500 g",
            listOf("800 g", "0,7 kg") to "1,5 kg",
            listOf("5 dl", "250 ml") to "750 ml",
            listOf("2", "500 g", "1") to "3 + 500 g",
            listOf("2 + 500 g", "1 kg") to "2 + 1.5 kg",
            listOf("a bunch", "", "a bunch", "2") to "a bunch + 2",
            listOf("", "") to "",
            listOf("1 cup", "2 cups") to "3 cup",
        )
        for ((qs, sum) in cases) assertEquals(sum, Quantity.add(qs))
        assertEquals("1 kg", Quantity.scale("500 g", 2))
        assertEquals("4.5", Quantity.scale("1.5", 3))
        assertEquals("", Quantity.scale("", 2))
    }

    @Test fun ingredients() = assertEquals(
        listOf(
            Meals.Ingredient("shop:flour", "Flour", "750 g", "Baking"),
            Meals.Ingredient("shop:onion", "Onion", "0.5", ""),
            Meals.Ingredient("shop:oil", "Oil", "2 tbsp", ""),
            Meals.Ingredient("shop:salt", "Salt", "", ""),
        ),
        Meals.ingredients("- 500g flour #baking\n\n• 1/2 onion\n2 tbsp oil\nsalt\n250 g Flour"),
    )

    @Test fun leftoversRepeatTheLastCookedMeal() {
        val rs = listOf(recipe("a", "dinner"), recipe("b", "lunch"), recipe("oats", "breakfast")).associateBy { it.id }
        fun plan(ms: List<Meal>) = Meals.plan(ms, rs).let { p -> ms.map { "${p[it.id]!!.title} ${p[it.id]!!.doses}" } }
        assertEquals(
            listOf("A 3", "OATS 2", "Pizza 0", "Leftovers: A 0", "Leftovers: A 0", "Leftovers: OATS 0", "Not cooking 0"),
            plan(listOf(
                cook(mon, "dinner", "a"), cook(tue, "breakfast", "oats"), mark(tue, "lunch", "out", "Pizza"), mark(tue, "dinner", "leftovers"),
                mark("2026-12-23", "lunch", "leftovers"), mark("2026-12-23", "breakfast", "leftovers"), mark("2026-12-23", "dinner", "out"),
            )),
        )
        assertEquals(listOf("Leftovers 0", "GONE 1"), plan(listOf(mark(mon, "lunch", "leftovers"), cook(mon, "dinner", "gone"))))
    }

    private val plenty = many(6, "b", "breakfast") + many(10, "m", "lunch", "dinner")

    @Test fun fillsTwoWeeks() {
        for (seed in 1..5) {
            val got = gen(emptyMap(), plenty, seed.toString())
            assertEquals(42, got.size)
            assertTrue(got.groupBy { it.recipeId }.values.all { it.size <= 3 })
            assertTrue(got.all { it.recipeId!!.startsWith("b") == (it.slot == "breakfast") })
            assertEquals(42, got.map { it.date + it.recipeId }.toSet().size)
        }
    }

    @Test fun samePicksAsTheWeb() {
        val r = Meals.SeededRandom(mon)
        assertEquals(listOf(127736, 691227, 319175), List(3) { (r.next() * 1e6).toInt() })
        assertEquals("b00 m06 m02 b01 m03 m01 b03 m05 m02 b05 m04 m08", gen(emptyMap(), plenty, mon, days = 4).joinToString(" ") { it.recipeId!! })
        assertEquals(gen(emptyMap(), plenty, "x"), gen(emptyMap(), plenty.reversed(), "x"))
        assertNotEquals(gen(emptyMap(), plenty, "x"), gen(emptyMap(), plenty, "y"))
    }

    @Test fun tooFewRecipes() {
        val got = gen(emptyMap(), many(2, "b", "breakfast"))
        assertEquals(6, got.size)
        val n = Meals.empty(map(got), mon, 14, today)
        assertEquals(mapOf("breakfast" to 8, "lunch" to 14, "dinner" to 14), n)
        assertEquals("8 breakfasts, 14 lunches and 14 dinners empty", Meals.describeEmpty(n))
        assertEquals("1 dinner empty", Meals.describeEmpty(mapOf("dinner" to 1)))
    }

    @Test fun keepsWhatIsThere() {
        assertEquals(41, gen(map(listOf(mark(mon, "dinner", "out"))), plenty, today = mon).size)
        assertEquals(3, gen(emptyMap(), plenty, today = "2027-01-03").size)
        val old = map(gen(emptyMap(), plenty)) +
            map(listOf(cook(mon, "lunch", "m00").copy(chosen = true), mark(mon, "dinner", "leftovers")))
        val got = gen(old, plenty, "other", replace = true)
        assertEquals(40, got.size)
        assertFalse(got.any { it.id == Meals.id(mon, "lunch") || it.id == Meals.id(mon, "dinner") })
        assertTrue(gen(old, emptyList(), replace = true).all { it.deleted })
    }

    @Test fun reroll() {
        val rs = many(2, "m", "dinner") + many(3, "b", "breakfast")
        val meals = map(listOf(cook(mon, "dinner", "m00")))
        assertEquals("m01", Meals.reroll(meals, rs, mon, "dinner", "s")!!.recipeId)
        assertNull(Meals.reroll(meals, rs.take(1), mon, "dinner", "s"))
    }

    @Test fun weeklyRun() {
        assertEquals("2026-12-28", Meals.autoFrom("2026-12-25", 5, today))
        assertEquals("2026-12-28", Meals.autoFrom("2026-12-27", 5, today))
        assertEquals("2026-12-28", Meals.autoFrom("2026-12-28", 5, today))
        assertNull(Meals.autoFrom("2026-12-24", 5, today))
        assertNull(Meals.autoFrom("2026-12-26", 5, "2026-12-25"))
        assertNull(Meals.autoFrom("2026-12-25", 0, today))
        assertNull(Meals.autoFrom("2026-12-25", 5, null))
    }

    // ---- shopping list ------------------------------------------------------------------

    private val lasagne = recipe("lasagne", "dinner", ingredients = "250 g pasta #dry\n200 g mince\nsalt")
    private val bolognese = recipe("bolognese", "dinner", ingredients = "100 g pasta\n300 g mince\n1 onion")

    /** A little store: applies what withShopping returns. */
    private inner class World {
        val meals = HashMap<String, Meal>()
        val recipes = HashMap(listOf(lasagne, bolognese).associateBy { it.id })
        val items = HashMap<String, ShopItem>()
        fun write(vararg rs: Rec) = rs.forEach { r ->
            when (r) { is Meal -> meals[r.id] = r; is Recipe -> recipes[r.id] = r; is ShopItem -> items[r.id] = r; else -> error("?") }
        }
        fun change(ms: List<Meal> = emptyList(), rs: List<Recipe> = emptyList()) = Meals.withShopping(meals, recipes, items, today, 50, ms, rs)
        fun plan(vararg ms: Meal) = write(*change(ms.toList()).toTypedArray())
        fun recipe(r: Recipe) = write(*change(rs = listOf(r)).toTypedArray())
        fun item(name: String) = items[Shop.id(name)]!!
        fun dinner() = meals[Meals.id(mon, "dinner")]!!
        fun list() = items.values.filter { it.onList && !it.deleted }.map { "${it.title} ${Shop.quantity(it)}".trim() }.sorted()
    }

    @Test fun addsUpWhatTheMealsNeed() = with(World()) {
        write(Shop.add("2 onion", null, 1).draft!!)
        plan(cook(mon, "dinner", "lasagne"), cook(tue, "dinner", "bolognese"))
        assertEquals(listOf("Mince 500 g", "Onion 3", "Pasta 350 g", "Salt"), list())
        assertEquals("Dry", item("pasta").aisle)
        assertEquals(Listed("lasagne", 1), dinner().listed)
    }

    @Test fun boughtOrRemovedStaysOff() = with(World()) {
        plan(cook(mon, "dinner", "lasagne"))
        assertEquals(emptyList<Rec>(), change())
        write(Shop.checkOut(item("mince")), Shop.remove(item("salt")))
        plan(mark(tue, "lunch", "out"))
        assertEquals(listOf("Pasta 250 g"), list())
    }

    @Test fun leftoversAddADose() = with(World()) {
        plan(cook(mon, "dinner", "lasagne"))
        write(Shop.checkOut(item("mince")))
        plan(mark(tue, "lunch", "leftovers"))
        assertEquals(listOf("Mince 200 g", "Pasta 500 g", "Salt"), list())
        plan(meals[Meals.id(tue, "lunch")]!!.copy(deleted = true))
        assertEquals(listOf("Pasta 250 g", "Salt"), list())
    }

    @Test fun swappingAMeal() = with(World()) {
        plan(cook(mon, "dinner", "lasagne"))
        write(Shop.toggleCart(item("salt"), 9))
        plan(cook(mon, "dinner", "bolognese").copy(listed = dinner().listed))
        assertEquals(listOf("Mince 300 g", "Onion 1", "Pasta 100 g", "Salt"), list())
        plan(dinner().copy(kind = "out", recipeId = null))
        assertEquals(listOf("Salt"), list())
    }

    @Test fun whatYouTypedStays() = with(World()) {
        write(Shop.remove(Shop.add("3 onion", null, 1).draft!!))
        plan(cook(mon, "dinner", "bolognese"))
        assertTrue("Onion 1" in list())
        write(Shop.add("2 onion", item("onion"), 2).draft!!)
        assertTrue("Onion 3" in list())
        plan(dinner().copy(deleted = true))
        assertEquals(listOf("Onion 2"), list())
    }

    @Test fun ownQuantity() = with(World()) {
        plan(cook(mon, "dinner", "bolognese"))
        write(Shop.setOwnQuantity(item("onion"), "2"))
        assertTrue("Onion 3" in list())
        write(Shop.setOwnQuantity(item("onion"), ""))
        assertTrue("Onion 1" in list())
        assertEquals("1", Shop.quantity(Shop.rename(item("onion"), "red onion", null).first()))
    }

    @Test fun editingARecipe() = with(World()) {
        plan(cook(mon, "dinner", "lasagne"), mark(tue, "lunch", "leftovers"))
        write(Shop.checkOut(item("salt")))
        recipe(lasagne.copy(ingredients = "300 g pasta\nsalt\n1 egg"))
        assertEquals(listOf("Egg 2", "Pasta 600 g"), list())
        recipe(recipes["lasagne"]!!.copy(deleted = true))
        assertEquals(emptyList<String>(), list())
        assertTrue(dinner().deleted)
    }

    @Test fun pastMealsAddNothing() = with(World()) {
        plan(cook("2026-12-18", "dinner", "lasagne"), mark(today, "lunch", "leftovers"))
        assertEquals(emptyList<String>(), list())
    }

    @Test fun jsonMatchesTheWeb() {
        val m = cook(mon, "dinner", "r1").copy(listed = Listed("r1", 2), updatedAt = 5, deviceId = "d")
        assertEquals(m, Codec.decode(Codec.encode(m)))
        val old = Codec.decode(PlannerJson.parseToJsonElement("""{"type":"shopItem","id":"shop:milk","updatedAt":1,"deviceId":"w","deleted":false,"title":"Milk"}""") as kotlinx.serialization.json.JsonObject) as ShopItem
        assertTrue(old.own && old.needs.isEmpty())
    }
}
