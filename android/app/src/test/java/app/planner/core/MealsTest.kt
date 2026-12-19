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
            listOf("1 can", "2 Cans") to "3 cans",
            listOf("1 box", "2 boxes") to "3 boxes",
            listOf("2 large", "2 large") to "4 large",
            listOf("2 fatias", "1 fatia") to "3 fatias",
        )
        for ((qs, sum) in cases) assertEquals(sum, Quantity.add(qs))
        assertEquals("1 kg", Quantity.scale("500 g", 2))
        assertEquals("4.5", Quantity.scale("1.5", 3))
        assertEquals("", Quantity.scale("", 2))
    }

    @Test fun takingFromHome() {
        fun check(have: String?, want: String, left: String?, used: String, missing: String?) =
            assertEquals("$have minus $want", Quantity.Taken(left, used, missing), Quantity.take(have, want))
        check(null, "200 g", null, "", "200 g")
        check(null, "", null, "", "")
        check("1 kg", "200 g", "800 g", "200 g", null)
        check("2 kg", "255 g", "1.745 kg", "255 g", null)
        check("200 g", "300 g", null, "200 g", "100 g")
        check("1 kg", "1000 g", null, "1 kg", null)
        check("", "300 g", "", "", null)
        check("half a bag", "300 g", "half a bag", "", null)
        check("1 kg", "", "1 kg", "", null)
        check("2 + 500 g", "3", "500 g", "2", "1")
        check("200 g", "2", "200 g", "", "2")
        check("1 l", "2 tbsp", "970 ml", "30 ml", null)
        check("1 kg", "1 tsp", "1 kg", "", null)
        check("2 tbsp", "3 tsp", "15 ml", "15 ml", null)
        check("3 cans", "1 can", "2 cans", "1 can", null)
        check("2 cans", "300 g", "2 cans", "", "300 g")
    }

    @Test fun packs() {
        for ((missing, pack, buy) in listOf(
            Triple("300 g", "1 kg", "1 kg"), Triple("1.2 kg", "1 kg", "2 kg"), Triple("1 kg", "1 kg", "1 kg"), Triple("7", "6", "12"),
            Triple("0.5", "", "1"), Triple("300 g", "", "300 g"), Triple("", "1 kg", "1 kg"), Triple("2 tbsp", "750 ml", "750 ml"),
            Triple("2 + 300 g", "500 g", "2 + 500 g"), Triple("300 g", "2", "300 g"), Triple("1.5 cans", "", "2 cans"),
        )) assertEquals("$missing in $pack", buy, Quantity.roundToPack(missing, pack))
        assertEquals("1.2 kg", Quantity.restock("200 g", "1 kg"))
        assertEquals("1 kg", Quantity.restock(null, "1 kg"))
        assertEquals("", Quantity.restock("200 g", ""))
        assertEquals("", Quantity.restock(null, "2 tbsp"))
    }

    @Test fun ingredients() = assertEquals(
        listOf(
            Shop.Ingredient("shop:flour", "Flour", "750 g", "Baking"),
            Shop.Ingredient("shop:onion", "Onion", "0.5", ""),
            Shop.Ingredient("shop:oil", "Oil", "2 tbsp", ""),
            Shop.Ingredient("shop:salt", "Salt", "", ""),
        ),
        Meals.ingredients("- 500g flour #baking\n\n• 1/2, onion\n2 tbsp, oil\nsalt\n250 g Flour"),
    )

    @Test fun leftoversRepeatTheLastCookedMeal() {
        val rs = listOf(recipe("a", "dinner"), recipe("b", "lunch"), recipe("oats", "breakfast")).associateBy { it.id }
        fun plan(ms: List<Meal>) = Meals.plan(ms, rs).let { p -> ms.map { "${p[it.id]!!.title} ${p[it.id]!!.doses}" } }
        assertEquals(
            listOf("A 2", "OATS 2", "Pizza 0", "Leftovers: A 0", "Leftovers: A 0", "Leftovers: OATS 0", "Not cooking 0"),
            plan(listOf(
                cook(mon, "dinner", "a"), cook(tue, "breakfast", "oats"), mark(tue, "lunch", "out", "Pizza"), mark(tue, "dinner", "leftovers"),
                mark("2026-12-23", "lunch", "leftovers"), mark("2026-12-23", "breakfast", "leftovers"), mark("2026-12-23", "dinner", "out"),
            )),
        )
        assertEquals(listOf("Leftovers 0", "GONE 1"), plan(listOf(mark(mon, "lunch", "leftovers"), cook(mon, "dinner", "gone"))))
    }

    private fun left(date: String, slot: String, from: String) = mark(date, slot, "leftovers").copy(from = from)

    @Test fun leftoversOfTheMealYouSaid() {
        val rs = listOf(recipe("a", "dinner"), recipe("b", "lunch")).associateBy { it.id }
        fun plan(vararg ms: Meal) = Meals.plan(ms.toList(), rs).let { p -> ms.map { "${p[it.id]!!.title} ${p[it.id]!!.doses}" } }
        val a = Meals.id(mon, "dinner")
        assertEquals(
            listOf("A 2", "B 1", "Leftovers: A 0", "Leftovers: A 0"),
            plan(cook(mon, "dinner", "a"), cook(tue, "dinner", "b"), left("2026-12-23", "lunch", a), left("2026-12-24", "lunch", a)),
        )
        assertEquals(listOf("A 4", "Leftovers: A 0"), plan(cook(mon, "dinner", "a").copy(doses = 4), left("2026-12-23", "lunch", a)))
        assertEquals(listOf("A 1", "Leftovers: A 0"), plan(cook(mon, "dinner", "a").copy(doses = 1), left("2026-12-23", "lunch", a)))
        assertEquals(
            listOf("B 1", "Not cooking 0", "Leftovers 0"),
            plan(cook(mon, "lunch", "b"), mark(mon, "dinner", "out"), left("2026-12-23", "lunch", a)),
        )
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

    // ---- the shopping list and what's at home ----------------------------------------------

    private val curry = recipe("curry", "dinner", ingredients = "200 g rice #dry\n1 onion\nsalt")
    private val risotto = recipe("risotto", "dinner", ingredients = "300 g rice\n0.5 onion\n2 tbsp oil")

    /** A little store: applies what the meal functions return. */
    private inner class World {
        val meals = HashMap<String, Meal>()
        val recipes = HashMap(listOf(curry, risotto).associateBy { it.id })
        val items = HashMap<String, ShopItem>()
        fun write(vararg rs: Rec) = rs.forEach { r ->
            when (r) { is Meal -> meals[r.id] = r; is Recipe -> recipes[r.id] = r; is ShopItem -> items[r.id] = r; else -> error("?") }
        }
        fun write(rs: List<Rec>) = write(*rs.toTypedArray())
        fun plan(vararg ms: Meal) = write(Meals.writes(meals, items, today, ms.toList()))
        fun recipe(r: Recipe) = write(Meals.writes(meals, items, today, emptyList(), listOf(r)))
        fun tick(date: String, slot: String, doses: Int? = null) = write(Meals.tick(meals, recipes, items, today, Meals.id(date, slot), doses))
        fun doses(date: String, slot: String, n: Int?) = write(Meals.setDoses(meals, recipes, items, Meals.id(date, slot), n))
        fun finish(id: String) = write(Meals.finish(meals, recipes, today, id))
        fun planned() = Meals.plan(meals.values, recipes)
        fun fridge() = Meals.leftovers(planned()).map { "${it.title} ${it.doses} in ${it.again.size}" }
        fun needed(name: String) = needs()[Shop.id(name)]?.quantity
        fun item(name: String) = items[Shop.id(name)]!!
        fun needs() = Meals.needs(Meals.plan(meals.values, recipes), today)
        fun row(name: String) = Shop.row(items[Shop.id(name)], needs()[Shop.id(name)])!!
        fun view() = Shop.view(items.values, needs())
        fun home(text: String) = write(Shop.addToHome(text, items[Shop.id(Shop.parse(text).title)], 1)!!)
        fun clear() = write(Shop.clearCart(items.values, Meals.items(recipes.values)))
        fun buy(vararg names: String) { for (n in names) row(n).let { write(Shop.toggleCart(it.item, 9, it.amount)) }; clear() }
        fun list() = view().aisles.flatMap { it.items }.map { "${it.title} ${it.amount}".trim() }.sorted()
        fun atHome() = Shop.home(items.values).flatMap { it.items }.map { "${it.title} ${it.stock}".trim() }.sorted()
        fun dinner() = meals[Meals.id(mon, "dinner")]!!
    }

    @Test fun needsAddUp() = with(World()) {
        plan(cook(mon, "dinner", "curry"), cook(tue, "dinner", "risotto"))
        assertEquals(listOf("Oil 2 tbsp", "Onion 2", "Rice 500 g", "Salt"), list())
        assertEquals(listOf("Dry", ""), view().aisles.map { it.name })
        write(Shop.add("2 onion", null, 1).draft!!, Shop.add("batteries", null, 1).draft!!)
        assertTrue("Onion 4" in list() && "Batteries" in list())
    }

    @Test fun aBagOfRiceLastsSeveralMeals() = with(World()) {
        plan(cook(mon, "dinner", "curry"), cook(tue, "dinner", "risotto"))
        write(Shop.setPack(row("rice").item, "1kg"))
        assertEquals("1 kg" to "500 g", row("rice").let { it.amount to it.missing })
        buy("rice", "onion", "salt", "oil")
        assertEquals(emptyList<String>(), list())
        assertEquals(listOf("Oil", "Onion 2", "Rice 1 kg", "Salt"), atHome())
        tick(mon, "dinner")
        assertEquals(listOf("Oil", "Onion 1", "Rice 800 g", "Salt"), atHome())
        assertEquals(emptyList<String>(), list())
        plan(*listOf(7L, 8L, 9L).map { cook(Dates.addDays(mon, it), "dinner", "curry") }.toTypedArray())
        assertEquals("1 kg" to "100 g", row("rice").let { it.amount to it.missing })
    }

    @Test fun cookingTakesEveryDoseAndGivesItBack() = with(World()) {
        home("1 kg rice")
        plan(cook(mon, "dinner", "curry"), mark(tue, "lunch", "leftovers"))
        tick(mon, "dinner")
        assertEquals(listOf("Rice 600 g"), atHome())
        assertTrue(dinner().cooked); assertEquals(mapOf("shop:rice" to "400 g"), dinner().used)
        assertEquals(emptyList<String>(), list())
        tick(mon, "dinner")
        assertEquals(listOf("Rice 1 kg"), atHome())
        tick(mon, "dinner")
        plan(cook(mon, "dinner", "risotto"))
        assertEquals(listOf("Rice 1 kg"), atHome())
        assertFalse(dinner().cooked); assertTrue(dinner().used.isEmpty())
    }

    @Test fun dosesPlannedOrSaid() = with(World()) {
        home("1 kg rice")
        val dinner = Meals.id(mon, "dinner")
        plan(cook(mon, "dinner", "curry"))
        assertEquals("200 g", needed("rice"))
        plan(left(tue, "lunch", dinner), left(tue, "dinner", dinner))
        assertEquals("400 g", needed("rice"))
        doses(mon, "dinner", 3)
        assertEquals("600 g", needed("rice"))
        doses(mon, "dinner", null)
        assertEquals("400 g", needed("rice"))
        tick(mon, "dinner", 4)
        assertEquals(listOf("Rice 200 g"), atHome())
        for ((n, at) in listOf(2 to listOf("Rice 600 g"), 9 to emptyList(), 3 to listOf("Rice 400 g"))) {
            doses(mon, "dinner", n)
            assertEquals(at, atHome())
        }
        tick(mon, "dinner")
        assertEquals(listOf("Rice 1 kg"), atHome())
        assertFalse(dinner().cooked); assertEquals(3, dinner().doses)
    }

    @Test fun untickingGoesBackToAutomatic() = with(World()) {
        plan(cook(mon, "dinner", "curry"))
        tick(mon, "dinner")
        assertEquals(1, dinner().doses)
        tick(mon, "dinner")
        plan(left(tue, "lunch", Meals.id(mon, "dinner")))
        assertEquals(2, planned()[Meals.id(mon, "dinner")]!!.doses)
    }

    @Test fun dosesWithoutTheRecipe() = with(World()) {
        home("1 kg rice")
        plan(cook(mon, "dinner", "curry"))
        tick(mon, "dinner")
        recipe(curry.copy(deleted = true))
        doses(mon, "dinner", 3)
        assertEquals(listOf("Rice 800 g"), atHome())
        assertEquals(listOf("CURRY 3 in 0"), fridge())
    }

    @Test fun leftoversStayUntilFinished() = with(World()) {
        val a = Meals.id(today, "lunch")
        val b = Meals.id(today, "dinner")
        plan(cook(today, "lunch", "curry"), cook(today, "dinner", "risotto"))
        tick(today, "lunch", 2)
        tick(today, "dinner")
        assertEquals(listOf("CURRY 2 in 0"), fridge())
        doses(today, "dinner", 3)
        assertEquals(listOf("RISOTTO 3 in 0", "CURRY 2 in 0"), fridge())
        val list = list()
        for (d in 1L..3L) plan(left(Dates.addDays(today, d), "lunch", a))
        plan(left("2026-12-20", "dinner", b))
        assertEquals(listOf("RISOTTO 3 in 1", "CURRY 2 in 3"), fridge())
        assertEquals(list, list())
        finish(a)
        assertEquals(listOf("RISOTTO 3 in 1"), fridge())
        assertNull(planned()[Meals.id("2026-12-20", "lunch")])
        assertEquals("Leftovers: RISOTTO", planned()[Meals.id("2026-12-20", "dinner")]!!.title)
        doses(today, "lunch", 3)
        assertEquals(listOf("RISOTTO 3 in 1", "CURRY 3 in 0"), fridge())
    }

    @Test fun finishingKeepsTodayAndBefore() = with(World()) {
        val a = Meals.id("2026-12-17", "dinner")
        plan(cook("2026-12-17", "dinner", "curry").copy(cooked = true, doses = 4))
        for (d in listOf("2026-12-18", today, "2026-12-20")) plan(left(d, "dinner", a))
        finish(a)
        assertEquals(listOf("2026-12-18", today), planned().values.filter { it.source != null }.map { it.meal.date }.sorted())
    }

    @Test fun whatAMealCanBeLeftoversOf() = with(World()) {
        recipe(recipe("oats", "breakfast"))
        plan(
            cook("2026-12-10", "dinner", "risotto").copy(cooked = true, doses = 2), cook("2026-12-17", "dinner", "risotto"),
            cook(mon, "dinner", "curry"), cook(tue, "breakfast", "oats"), cook(tue, "lunch", "risotto"), cook(tue, "dinner", "curry"),
        )
        fun ids(date: String, slot: String) = Meals.leftoverChoices(planned(), date, slot, today).map { it.meal.id }
        val old = Meals.id("2026-12-10", "dinner")
        val monday = Meals.id(mon, "dinner")
        assertEquals(listOf(Meals.id(tue, "lunch"), monday, old, Meals.id(tue, "breakfast")), ids(tue, "dinner"))
        assertEquals(listOf(monday, old), ids(tue, "breakfast"))
        assertEquals(listOf(old), ids("2026-12-30", "dinner"))
    }

    @Test fun whereLeftoversCanGo() = with(World()) {
        plan(cook(today, "lunch", "curry"), cook(today, "dinner", "risotto"))
        tick(today, "lunch")
        val places = Meals.leftoverPlaces(planned(), meals[Meals.id(today, "lunch")]!!, today)
        assertEquals(listOf("dinner" to "RISOTTO", "breakfast" to null), places.take(2).map { it.slot to it.planned?.title })
        assertEquals(22, places.size)
    }

    @Test fun neverBelowZero() = with(World()) {
        home("150 g rice")
        plan(cook(mon, "dinner", "curry"))
        assertEquals("50 g", row("rice").missing)
        tick(mon, "dinner")
        assertEquals(emptyList<String>(), atHome())
        tick(mon, "dinner")
        assertEquals(listOf("Rice 150 g"), atHome())
    }

    @Test fun thrownAway() = with(World()) {
        home("1 kg rice")
        plan(cook(mon, "dinner", "curry"))
        assertEquals(listOf("Onion 1", "Salt"), list())
        write(Shop.setStock(item("rice"), null))
        assertTrue("Rice 200 g" in list())
        write(Shop.setStock(item("rice"), "50g"))
        assertTrue("Rice 150 g" in list())
    }

    @Test fun haveItAlready() = with(World()) {
        home("50 g rice")
        plan(cook(mon, "dinner", "curry"))
        write(Shop.haveAtHome(row("rice")), Shop.haveAtHome(row("salt")))
        assertEquals(listOf("Rice 200 g", "Salt"), atHome())
        assertEquals(listOf("Onion 1"), list())
    }

    @Test fun rowQuantity() = with(World()) {
        plan(cook(mon, "dinner", "curry"))
        assertEquals("", Shop.rowQuantity(row("onion")))
        write(Shop.setRowQuantity(row("onion"), "2", 5))
        assertEquals("2" to "3", Shop.rowQuantity(row("onion")) to row("onion").amount)
        write(Shop.setRowQuantity(row("onion"), "", 5))
        assertEquals("1", row("onion").amount)
        write(Shop.toggleCart(row("onion").item, 9, "1"))
        write(Shop.setRowQuantity(row("onion"), "6", 5))
        assertEquals("6", view().cart.single().amount)
        clear()
        assertEquals(listOf("Onion 6"), atHome())
    }

    @Test fun onlyIngredientsAreKeptAtHome() = with(World()) {
        write(Shop.add("2 soap", null, 1).draft!!, Shop.add("6 eggs", null, 1).draft!!)
        home("2 eggs")
        buy("soap", "eggs")
        assertEquals(listOf("Eggs 8"), atHome())
        assertFalse(item("soap").onList); assertEquals(1, item("soap").timesBought); assertNull(item("soap").stock)
    }

    @Test fun addingToHome() = with(World()) {
        home("1 kg rice"); home("500 g rice"); home("rice")
        assertEquals(listOf("Rice 1.5 kg"), atHome())
        assertNull(Shop.addToHome(" ", null, 1))
    }

    @Test fun pastCookedAndDeleted() = with(World()) {
        plan(cook("2026-12-18", "dinner", "curry"), cook(mon, "dinner", "curry"), cook(tue, "dinner", "curry"))
        tick(mon, "dinner")
        assertEquals(listOf("Onion 1", "Rice 200 g", "Salt"), list())
        recipe(curry.copy(ingredients = "1 egg"))
        assertEquals(listOf("Egg 1"), list())
        recipe(curry.copy(deleted = true))
        assertEquals(emptyList<String>(), list())
        assertEquals(listOf(Meals.id(tue, "dinner")), meals.values.filter { it.deleted }.map { it.id })
    }

    @Test fun regeneratingKeepsCookedMeals() = with(World()) {
        plan(cook(mon, "dinner", "curry"))
        tick(mon, "dinner")
        assertFalse(gen(meals, recipes.values.toList(), replace = true).any { it.id == Meals.id(mon, "dinner") })
    }

    @Test fun jsonMatchesTheWeb() {
        val m = cook(mon, "dinner", "r1").copy(cooked = true, used = mapOf("shop:rice" to "400 g"), doses = 2, from = "x", finished = true, updatedAt = 5, deviceId = "d")
        assertEquals(m, Codec.decode(Codec.encode(m)))
        val old = Codec.decode(PlannerJson.parseToJsonElement("""{"type":"shopItem","id":"shop:milk","updatedAt":1,"deviceId":"w","deleted":false,"title":"Milk"}""") as kotlinx.serialization.json.JsonObject) as ShopItem
        assertTrue(old.stock == null && old.pack == "" && old.buying == null)
    }
}
