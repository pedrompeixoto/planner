package app.planner.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Same cases as shared/test/tidy.test.ts */
class TidyTest {
    private val today = "2026-12-19"
    private val dinner = "meal:2026-12-20:dinner"
    private val onion = Sizes("", "g", mapOf("" to 125.0))
    private val flour = Sizes("g", "g", mapOf("cup" to 125.0, "tbsp" to 8.0))
    private val cans = Sizes("can", "g", mapOf("can" to 400.0, "" to 100.0))
    private fun answer(s: Sizes, pack: String = "") = Tidy.SizeAnswer(s.unit, s.base, s.each, pack)
    private fun item(title: String) = ShopItem(id = Shop.id(title), title = title, addedAt = 1, createdAt = 1)
    private fun known(title: String) = item(title).copy(onList = false)

    /** Items, and a recipe cooked tomorrow with these ingredients. */
    private inner class World(vararg items: ShopItem, ingredients: String = "") {
        val map = LinkedHashMap(items.associateBy { it.id })
        val recipes = mapOf("r" to Recipe(id = "r", title = "R", slots = listOf("dinner"), ingredients = ingredients, createdAt = 1))
        val meals = LinkedHashMap(mapOf(dinner to Meals.new("2026-12-20", "dinner").copy(recipeId = "r")))
        val needsOf = { m: Map<String, ShopItem> -> Meals.needs(Meals.plan(meals.values, recipes), today, m) }
        fun write(xs: List<Rec>) { for (x in xs) when (x) { is Meal -> meals[x.id] = x; is ShopItem -> map[x.id] = x; else -> error("$x") } }
        fun write(vararg xs: Rec) = write(xs.toList())
        fun get(name: String) = map.getValue(Shop.id(name))
        fun list() = Shop.view(map.values, needsOf(map)).aisles.flatMap { it.items }.map { "${it.title} ${it.amount}".trim() }.sorted()
        fun tick() = write(Meals.tick(meals, recipes, map, today, dinner))
        /** An answer to this world's question, by name. */
        fun answer(sizes: Map<String, Tidy.SizeAnswer> = emptyMap(), vararg merge: List<String>): List<Tidy.Line> {
            val ask = Tidy.ask(map, needsOf(map))
            val byId = sizes.mapKeys { Shop.id(it.key) }
            return Tidy.lines(ask, Tidy.ReviewResponse(ask.ids.map { byId[it] }, merge.map { g -> g.map { ask.ids.indexOf(Shop.id(it)) } }), map, needsOf)
        }
        fun preview(line: Tidy.Line) = Tidy.preview(line, map, needsOf)
        fun apply(lines: List<Tidy.Line>) = Tidy.apply(lines, map, needsOf, 5).also { write(it.writes) }
    }

    @Test fun amountsInTheUnitBought() {
        fun check(q: String, s: Sizes?, pack: String, out: String) = assertEquals(q, out, Quantity.inBuyUnit(q, s, pack))
        check("2 + 500 g", onion, "", "6")
        check("450 g", onion, "", "4")
        check("2", onion, "", "2")
        check("2 cup", flour, "", "250 g")
        check("2 cup + 1 kg", flour, "", "1.25 kg")
        check("2 cans + 400 g", cans, "", "3 cans")
        check("400 g", cans, "", "1 can")
        check("2 + a few", onion, "", "2 + a few")
        check("1 lb", flour, "", "454 g")
        check("2 + 500 g", onion, "1 kg", "750 g")
        check("2 tbsp", Sizes("ml", "ml"), "", "30 ml")
        check("2 + a bunch", Sizes("g", "g", mapOf("" to 5.0, "a bunch" to 30.0)), "", "40 g")
        check("2 + 500 g", null, "", "2 + 500 g")
        assertEquals("1 kg", Quantity.roundToPack("2 cup", "1 kg", flour))
        assertEquals("6", Quantity.roundToPack("2 + 500 g", "", onion))
    }

    @Test fun takingWithSizes() {
        fun check(have: String, want: String, s: Sizes, left: String?, used: String, missing: String?) =
            assertEquals("$have minus $want", Quantity.Taken(left, used, missing), Quantity.take(have, want, s))
        check("1 kg", "2 cup", flour, "750 g", "250 g", null)
        check("200 g", "2 cup", flour, null, "200 g", "0.4 cup")
        check("2 + 500 g", "3", onion, "375 g", "2 + 125 g", null)
        check("1 kg", "2 tbsp", flour, "984 g", "16 g", null)
        check("2 cans", "300 g", cans, "1.25 cans", "0.75 can", null)
        check("1 jar", "300 g", cans, "1 jar", "", "300 g")
        check("1 kg", "1 tsp", flour, "1 kg", "", null)
        check("", "2 cup", flour, "", "", null)
    }

    @Test fun sizesAsText() {
        assertEquals("1 can ≈ 400 g, 1 ≈ 100 g", Quantity.describe(cans))
        fun read(text: String, was: Sizes? = cans) = Quantity.parseSizes(text, was).also { assertTrue(text, it.ok) }.sizes
        assertEquals(cans, read("1 can ≈ 400 g, 1 ≈ 100 g"))
        assertEquals(Sizes("can", "g", mapOf("can" to 500.0)), read("can = 0,5 kg"))
        assertEquals(Sizes("g", "g", mapOf("a bunch" to 30.0)), read("a bunch = 30g", null))
        assertEquals(Sizes("g", "g", mapOf("cup" to 120.0)), read("1 cups = 120 g"))
        assertNull(read(" "))
        for (bad in listOf("1 can", "2 cans = 800 g", "1 can = 0 g", "1 can = 400 g, 1 cup = 200 ml", "= 5 g", "1 g = 2 g"))
            assertFalse(bad, Quantity.parseSizes(bad, cans).ok)
    }

    @Test fun aisles() {
        val w = World(item("Milk").copy(aisle = "Dairy"), item("Bananas"), item("Soap"), item("Tea"), known("Salt"), item("Eggs").copy(inCart = true), ingredients = "rice\nbeans #tins")
        assertEquals(listOf("Bananas", "Rice", "Soap", "Tea"), Tidy.withoutAisle(w.map, w.needsOf(w.map)).map { it.title }.sorted())
        w.write(item("Bananas").copy(aisle = "Fruit"), item("Tea").copy(inCart = true))
        val out = Tidy.aisleWrites(listOf("Bananas", "Rice", "Soap", "Tea").map(Shop::id), listOf("Produce", "Pantry", null, "Drinks"), w.map, w.needsOf(w.map))
        assertEquals(listOf(Triple("Rice", "Pantry", false)), out.map { Triple(it.title, it.aisle, it.onList) })
    }

    private fun merged() = World(known("Tomatoes").copy(aisle = "Produce"), known("Tomato").copy(sameAs = "shop:tomatoes"), ingredients = "3 tomato\n400 g tomatoes")

    @Test fun mergedNamesMeanTheKeptItem() {
        val w = merged()
        assertEquals(listOf("Tomatoes 3 + 400 g"), w.list())
        assertEquals(setOf("shop:tomatoes"), Meals.items(w.recipes.values, w.map))
        val kept = Shop.find(w.map, "tomato")
        val r = Shop.add("2 tomato", kept, 5)
        assertEquals("shop:tomatoes", r.id)
        assertEquals(listOf("shop:tomatoes", "Tomatoes", "2", true), r.draft!!.let { listOf(it.id, it.title, it.quantity, it.onList) })
        val home = Shop.addToHome("1 kg tomato", kept, 5)!!
        assertEquals(listOf("shop:tomatoes", "Tomatoes", "1 kg"), listOf(home.id, home.title, home.stock))
        assertEquals("🛒 Tomatoes · 2 · Produce", Shop.describe("2 tomato", kept))
        assertEquals(listOf("Tomatoes"), Shop.suggest(w.map.values, "tom").map { it.title })
    }

    @Test fun cookingMergedItems() {
        val w = merged()
        w.write(w.get("Tomatoes").copy(stock = "5 + 1 kg"))
        w.tick()
        assertEquals("2 + 600 g", w.get("Tomatoes").stock)
        assertEquals(mapOf("shop:tomatoes" to "3 + 400 g"), w.meals.getValue(dinner).used)
        w.tick()
        assertEquals("5 + 1 kg", w.get("Tomatoes").stock)
        // taken under the other name, before the merge
        val was = w.meals.getValue(dinner).copy(cooked = true, used = mapOf("shop:tomato" to "1"))
        w.write(Meals.writes(mapOf(dinner to was), w.map, today, listOf(was.copy(cooked = false))))
        assertEquals("6 + 1 kg", w.get("Tomatoes").stock)
    }

    @Test fun separatingForgettingRenaming() {
        val w = merged()
        w.write(Shop.separate(w.get("Tomato")))
        assertEquals(listOf("Tomato 3", "Tomatoes 400 g"), w.list())
        val g = merged()
        g.write(g.get("Tomatoes").copy(deleted = true))
        assertEquals("shop:tomato", Shop.mainId(g.map, "shop:tomato"))
        assertEquals("Tomato" to null, Shop.add("tomato", Shop.find(g.map, "tomato"), 5).draft!!.let { it.title to it.sameAs })
        val r = merged()
        r.write(Shop.rename(r.get("Tomatoes"), "Plum tomatoes", r.map))
        assertEquals("shop:plum tomatoes", Shop.mainId(r.map, "shop:tomato"))
        val back = merged()
        back.write(Shop.rename(back.get("Tomatoes"), "tomato", back.map))
        assertEquals(listOf("Tomato", null, false, "Produce"), back.get("Tomato").let { listOf(it.title, it.sameAs, it.deleted, it.aisle) })
        assertTrue(back.get("Tomatoes").deleted)
        val onto = merged()
        onto.write(item("Passata").copy(quantity = "1"))
        onto.write(Shop.rename(onto.get("Passata"), "tomato", onto.map))
        assertEquals(listOf("Tomatoes", "1", true), onto.get("Tomatoes").let { listOf(it.title, it.quantity, it.onList) })
        // two devices that merged both ways agree
        val loop = World(item("A").copy(sameAs = "shop:b"), item("B").copy(sameAs = "shop:a"))
        assertEquals(listOf("shop:a", "shop:a"), listOf("shop:a", "shop:b").map { Shop.mainId(loop.map, it) })
    }

    @Test fun reviewAsks() {
        val w = World(item("Onion").copy(quantity = "500 g"), known("Rice").copy(stock = "1 kg"), item("Eggs").copy(inCart = true), known("Salt"), item("Beer").copy(quantity = "6"),
            ingredients = "2 onion\n2 cups flour")
        assertEquals(
            listOf(
                Tidy.ReviewItem("Flour", "2 cup", listOf("cup"), "", true),
                Tidy.ReviewItem("Beer", "6", listOf(""), "", false),
                Tidy.ReviewItem("Onion", "500 g + 2", listOf(""), "", true),
                Tidy.ReviewItem("Rice", "1 kg", emptyList(), "", false),
            ),
            Tidy.ask(w.map, w.needsOf(w.map)).request.items,
        )
    }

    @Test fun sizesMakeAmountsAddUp() {
        val w = World(item("Onion").copy(quantity = "500 g"), known("Flour").copy(stock = "1 kg"), ingredients = "2 onion\n2 cups flour\n2 tbsp oil")
        val lines = w.answer(mapOf("Onion" to answer(onion), "Flour" to answer(flour, "1 kg"), "Oil" to answer(Sizes("ml", "ml"), "500 ml")))
        assertEquals(
            listOf(
                listOf("Oil", "2 tbsp", "500 ml", ""),
                listOf("Flour", "2 cup", "enough at home", "1 cup ≈ 125 g, 1 tbsp ≈ 8 g"),
                listOf("Onion", "500 g + 2", "6", "1 ≈ 125 g"),
            ),
            lines.map { l -> w.preview(l)!!.let { listOf(it.title, it.before[0].amount, it.after, it.sizes) } },
        )
        assertEquals(0, w.apply(lines).skipped)
        assertEquals(listOf("Oil 500 ml", "Onion 6"), w.list())
        assertEquals("500 g", w.get("Onion").quantity)
        assertEquals("", w.get("Flour").pack)
        assertEquals(emptyList<Tidy.Line>(), w.answer())
        w.tick()
        assertEquals("750 g", w.get("Flour").stock)
        assertEquals("6", Shop.checkOut(item("Onion").copy(quantity = "2", stock = "500 g", sizes = onion, inCart = true, buying = "2"), emptySet()).stock)
    }

    @Test fun merging() {
        val w = World(
            item("Tomatoes").copy(quantity = "2", addedAt = 7, timesBought = 3, note = "ripe"),
            known("Tomato").copy(stock = "1", aisle = "Produce", timesBought = 1), known("Plum").copy(stock = "1"), known("Plums").copy(stock = "2"),
            ingredients = "3 tomato\n400 g tomatoes",
        )
        val lines = w.answer(mapOf("Tomatoes" to answer(Sizes("", "g", mapOf("" to 100.0)))), listOf("Tomatoes", "Tomato"), listOf("Plum", "Plums"), listOf("Tomato", "Plum"))
        assertEquals(listOf(listOf("shop:tomatoes", "shop:tomato")), lines.map { it.ids })
        assertEquals(
            Tidy.Preview(listOf(Tidy.Before("shop:tomatoes", "Tomatoes", "2 + 400 g"), Tidy.Before("shop:tomato", "Tomato", "2")), "Tomatoes", "8", "1 ≈ 100 g"),
            w.preview(lines[0]),
        )
        assertEquals("Tomato" to "8", w.preview(lines[0].keeping("shop:tomato"))!!.let { it.title to it.after })
        w.apply(lines)
        assertEquals(listOf("Tomatoes 8"), w.list())
        assertEquals(listOf("2", "1", "Produce", "ripe", 4, 7L), w.get("Tomatoes").let { listOf(it.quantity, it.stock, it.aisle, it.note, it.timesBought, it.addedAt) })
        assertEquals(listOf("shop:tomatoes", false, null, 0), w.get("Tomato").let { listOf(it.sameAs, it.onList, it.stock, it.timesBought) })
    }

    @Test fun mergingWhatOnlyMealsWant() {
        val w = World(ingredients = "2 scallion\n100 g spring onion")
        val lines = w.answer(emptyMap(), listOf("Spring onion", "Scallion"))
        assertEquals("2 + 100 g", w.preview(lines[0])!!.after)
        w.apply(lines)
        assertEquals(listOf("Spring onion 2 + 100 g"), w.list())
        assertEquals(false to 5L, w.get("Spring onion").let { it.onList to it.createdAt })
    }

    @Test fun changedMeanwhileAndCorrected() {
        val w = World(item("Tomatoes"), item("Tomato"), item("Onion").copy(quantity = "2 + 500 g"))
        val lines = w.answer(mapOf("Onion" to answer(onion)), listOf("Tomatoes", "Tomato"))
        w.write(item("Tomato").copy(inCart = true))
        val r = Tidy.apply(lines, w.map, w.needsOf, 5)
        assertEquals(1, r.skipped)
        assertEquals(listOf("Onion"), r.writes.map { it.title })
        val sizes = Quantity.parseSizes("1 ≈ 100 g", lines[1].sizes).sizes
        assertEquals("7", w.preview(lines[1].copy(sizes = sizes))!!.after)
    }

    @Test fun jsonMatchesTheWeb() {
        val text = """{"type":"shopItem","id":"shop:a","updatedAt":1,"deviceId":"d","deleted":false,"title":"A","sizes":{"unit":"","base":"g","each":{"":125}},"sameAs":"shop:b"}"""
        val it = PlannerJson.decodeFromString(ShopItem.serializer(), text)
        assertEquals(onion to "shop:b", it.sizes to it.sameAs)
        val r = PlannerJson.decodeFromString(Tidy.ReviewResponse.serializer(), """{"sizes":[null,{"unit":"ml","base":"ml","each":{},"pack":"1 l"}],"merge":[[1,0]]}""")
        assertEquals("1 l", r.sizes[1]!!.pack)
    }
}
