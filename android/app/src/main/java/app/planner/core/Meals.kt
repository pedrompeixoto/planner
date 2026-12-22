package app.planner.core

/**
 * The meal plan: breakfast, lunch and dinner per day, filled at random from your recipes, what it
 * still needs (for the shopping list), and taking a cooked meal's ingredients out of what's at home. Port of shared/src/meals.ts; same cases in MealsTest.
 */
object Meals {
    val SLOTS = listOf("breakfast", "lunch", "dinner")
    /** A recipe comes up at most this many times in one generated stretch. */
    const val MAX_REPEATS = 3
    const val PLAN_DAYS = 14

    fun id(date: String, slot: String) = "meal:$date:$slot"
    fun new(date: String, slot: String) = Meal(id = id(date, slot), date = date, slot = slot)
    private val inOrder = compareBy<Meal>({ it.date }, { SLOTS.indexOf(it.slot) })

    // ---- ingredients ---------------------------------------------------------------

    private val BULLET = Regex("^[-*•]\\s*")
    private val FRACTION = Regex("^(\\d+)/([1-9]\\d*)(?=[\\s,])")

    /** The recipe's lines: "- 1/2 onion" → Onion, 0.5. The same thing on two lines is added up. */
    fun ingredients(text: String): List<Shop.Ingredient> {
        val out = LinkedHashMap<String, Shop.Ingredient>()
        for (raw in text.split("\n")) {
            val line = FRACTION.replace(BULLET.replaceFirst(raw.trim(), "")) { m -> Quantity.round2(m.groupValues[1].toDouble() / m.groupValues[2].toDouble()) }
            val p = Shop.parse(line)
            if (p.title.isEmpty()) continue
            val id = Shop.id(p.title)
            val had = out[id]
            out[id] = Shop.Ingredient(
                id, had?.title ?: p.title, Quantity.add(listOf(had?.quantity ?: "", p.quantity ?: "")),
                had?.aisle?.ifEmpty { null } ?: p.aisle ?: "",
            )
        }
        return out.values.toList()
    }

    // ---- reading the plan ------------------------------------------------------------

    /**
     * `title`: "Lasagne", "Leftovers: Lasagne", "Pizza". `doses`: how many are cooked. `recipe`: what to
     * cook, or what's eaten again. `source`: the cooked meal leftovers repeat. `again`: the meals that
     * eat a cooked one again.
     */
    data class Planned(val meal: Meal, val title: String, val doses: Int, val recipe: Recipe?, val source: Meal?, val again: List<Meal> = emptyList()) {
        /** Doses when you don't say: one, or one more to keep once leftovers are planned. */
        val autoDoses get() = if (again.isEmpty()) 1 else 2
    }

    /**
     * Every live meal by id. Leftovers repeat the meal they were taken `from`; older records don't say
     * which: the nearest earlier lunch or dinner that was cooked (a breakfast: the nearest earlier breakfast).
     */
    fun plan(meals: Collection<Meal>, recipes: Map<String, Recipe>): Map<String, Planned> {
        val live = meals.filter { !it.deleted }.sortedWith(inOrder)
        val byId = live.associateBy { it.id }
        val sources = HashMap<String, Meal>()
        var breakfast: Meal? = null
        var main: Meal? = null
        for (m in live) when (m.kind) {
            "cook" -> if (m.slot == "breakfast") breakfast = m else main = m
            "leftovers" -> (if (m.from != null) byId[m.from] else if (m.slot == "breakfast") breakfast else main)
                ?.takeIf { it.kind == "cook" }?.let { sources[m.id] = it }
        }
        val again = live.filter { it.id in sources }.groupBy { sources.getValue(it.id).id }
        fun recipe(m: Meal) = m.recipeId?.let { recipes[it] }?.takeIf { !it.deleted }
        return live.associate { m ->
            val from = sources[m.id]
            m.id to when {
                m.kind == "cook" -> Planned(m, recipe(m)?.title ?: m.title, 0, recipe(m), null, again[m.id] ?: emptyList())
                    .let { it.copy(doses = m.doses ?: it.autoDoses) }
                from != null -> Planned(m, "Leftovers: ${recipe(from)?.title ?: from.title}", 0, recipe(from), from)
                m.kind == "leftovers" -> Planned(m, "Leftovers", 0, null, null)
                else -> Planned(m, m.note.ifEmpty { "Not cooking" }, 0, null, null)
            }
        }
    }

    /** Meals still empty from `from` for `days` days, by slot. */
    fun empty(meals: Map<String, Meal>, from: String, days: Int, today: String): Map<String, Int> =
        SLOTS.associateWith { slot ->
            (0 until days).count { i ->
                val d = Dates.addDays(from, i.toLong())
                d >= today && meals[id(d, slot)]?.deleted != false
            }
        }

    /** "4 breakfasts and 1 dinner empty", or "" */
    fun describeEmpty(n: Map<String, Int>): String {
        val plural = mapOf("breakfast" to "breakfasts", "lunch" to "lunches", "dinner" to "dinners")
        val parts = SLOTS.filter { (n[it] ?: 0) > 0 }.map { "${n[it]} ${if (n[it] == 1) it else plural[it]}" }
        if (parts.isEmpty()) return ""
        return (if (parts.size > 1) parts.dropLast(1).joinToString(", ") + " and " else "") + parts.last() + " empty"
    }

    // ---- random picks ----------------------------------------------------------------

    /** The same numbers on every device for the same seed (mulberry32 over an FNV-1a hash). */
    class SeededRandom(seed: String) {
        private var a = seed.fold(0x811c9dc5.toInt()) { h, c -> (h xor c.code) * 0x01000193 }
        fun next(): Double {
            a += 0x6d2b79f5
            var t = (a xor (a ushr 15)) * (a or 1)
            t = (t + (t xor (t ushr 7)) * (t or 61)) xor t
            return (t xor (t ushr 14)).toUInt().toDouble() / 4294967296.0
        }
    }

    /** How likely a recipe is the more often it's already in the stretch; a day apart is less likely too. */
    private val WEIGHT = doubleArrayOf(9.0, 3.0, 1.0)
    private const val DAY_APART = 0.1

    /** One random recipe for a meal, or null if none may be used. `uses` = dates each recipe is cooked on. */
    private fun pick(pool: List<Recipe>, uses: Map<String, List<String>>, date: String, counts: (String) -> Boolean, rnd: SeededRandom): Recipe? {
        val near = listOf(Dates.addDays(date, -1), Dates.addDays(date, 1))
        val weights = pool.map { r ->
            val on = uses[r.id] ?: emptyList()
            val n = on.count(counts)
            if (n >= MAX_REPEATS || date in on) 0.0 else WEIGHT[n] * (if (on.any { it in near }) DAY_APART else 1.0)
        }
        val total = weights.fold(0.0) { x, w -> x + w }
        if (total <= 0) return null
        var x = rnd.next() * total
        var last: Recipe? = null
        for ((i, r) in pool.withIndex()) {
            if (weights[i] == 0.0) continue
            last = r
            x -= weights[i]
            if (x < 0) break
        }
        return last
    }

    private fun live(recipes: Collection<Recipe>) = recipes.filter { !it.deleted }.sortedBy { it.id }

    private const val ATTEMPTS = 40

    /**
     * Fills the empty meals of `days` days from `from` (never before today). With too few recipes the
     * rest stays empty. `replace`: new random picks too, except the ones you chose or cooked and your marks.
     * Returns only the meals that change.
     */
    fun generate(meals: Map<String, Meal>, recipes: Collection<Recipe>, from: String, today: String, seed: String,
                 days: Int = PLAN_DAYS, replace: Boolean = false): List<Meal> {
        val end = Dates.addDays(from, days.toLong())
        val inStretch = { d: String -> d >= from && d < end }
        val all = live(recipes)
        fun replaced(m: Meal) = replace && m.kind == "cook" && !m.chosen && !m.cooked && m.date >= today && inStretch(m.date)

        val kept = HashMap<String, List<String>>()
        fun use(uses: HashMap<String, List<String>>, id: String, d: String) { uses[id] = (uses[id] ?: emptyList()) + d }
        for (m in meals.values) if (!m.deleted && m.kind == "cook" && m.recipeId != null && !replaced(m)) use(kept, m.recipeId, m.date)

        val open = ArrayList<Pair<String, String>>()
        for (i in 0 until days) {
            val date = Dates.addDays(from, i.toLong())
            if (date < today) continue
            for (slot in SLOTS) {
                val m = meals[id(date, slot)]
                if (m == null || m.deleted || replaced(m)) open += date to slot
            }
        }

        // recipes that suit several meals can run out for the last ones: try again, keep the fullest plan
        val rnd = SeededRandom(seed)
        var best: Map<String, Recipe> = emptyMap()
        val most = open.count { (_, slot) -> all.any { slot in it.slots } }
        var a = 0
        while (a < ATTEMPTS && best.size < most) {
            val uses = HashMap(kept)
            val got = HashMap<String, Recipe>()
            for ((date, slot) in open) {
                val r = pick(all.filter { slot in it.slots }, uses, date, inStretch, rnd) ?: continue
                use(uses, r.id, date)
                got[id(date, slot)] = r
            }
            if (got.size > best.size) best = got
            a++
        }

        return open.mapNotNull { (date, slot) ->
            val had = meals[id(date, slot)]
            val r = best[id(date, slot)]
            when {
                r != null -> new(date, slot).copy(recipeId = r.id, title = r.title)
                had != null && !had.deleted -> had.copy(deleted = true)
                else -> null
            }
        }
    }

    /** Another random recipe for one meal; null if there's no other that suits it. */
    fun reroll(meals: Map<String, Meal>, recipes: Collection<Recipe>, date: String, slot: String, seed: String): Meal? {
        val had = meals[id(date, slot)]
        val current = had?.takeIf { !it.deleted }?.recipeId
        val pool = live(recipes).filter { slot in it.slots && it.id != current }
        val uses = HashMap<String, List<String>>()
        for (m in meals.values) if (!m.deleted && m.kind == "cook" && m.recipeId != null && m.id != id(date, slot))
            uses[m.recipeId] = (uses[m.recipeId] ?: emptyList()) + m.date
        val from = Dates.addDays(date, -7)
        val to = Dates.addDays(date, 7)
        val rnd = SeededRandom(seed)
        // asked for by hand: rather a recipe that's been used a lot than nothing
        val r = pick(pool, uses, date, { it in from..to }, rnd) ?: pool.getOrNull((rnd.next() * pool.size).toInt()) ?: return null
        return new(date, slot).copy(recipeId = r.id, title = r.title)
    }

    // ---- the weekly run ----------------------------------------------------------------

    /**
     * On `day` (1 = Mon … 7 = Sun, 0 = off) the two weeks from next Monday are filled. Returns that
     * Monday if a run is due and hasn't happened (`last` = date of the last one), else null.
     */
    fun autoFrom(today: String, day: Int, last: String?): String? {
        if (day !in 1..7 || last == null) return null
        val run = Dates.addDays(today, -((Dates.weekday(today) - day + 7) % 7).toLong())
        return if (last < run) Dates.addDays(Dates.startOfWeek(run), 7) else null
    }

    // ---- what the plan needs, and cooking --------------------------------------------

    /** Everything the meals still to cook from today on need, added up, by shopping item (merged ones together). */
    fun needs(plan: Map<String, Planned>, today: String, items: Map<String, ShopItem> = emptyMap()): Map<String, Shop.Ingredient> {
        val out = LinkedHashMap<String, Shop.Ingredient>()
        val parsed = HashMap<String, List<Shop.Ingredient>>()
        for (p in plan.values.sortedWith { a, b -> inOrder.compare(a.meal, b.meal) }) {
            if (p.meal.kind != "cook" || p.meal.cooked || p.meal.date < today || p.recipe == null) continue
            for (g in parsed.getOrPut(p.recipe.id) { ingredients(p.recipe.ingredients) }) {
                val id = Shop.mainId(items, g.id)
                val had = out[id]
                out[id] = Shop.Ingredient(
                    id, had?.title ?: if (id == g.id) g.title else items.getValue(id).title, Quantity.add(listOf(had?.quantity ?: "", Quantity.scale(g.quantity, p.doses))),
                    had?.aisle?.ifEmpty { null } ?: g.aisle,
                )
            }
        }
        return out
    }

    /** The shopping items your recipes use: what's kept at home once bought. */
    fun items(recipes: Collection<Recipe>, items: Map<String, ShopItem> = emptyMap()): Set<String> =
        recipes.filter { !it.deleted }.flatMapTo(HashSet()) { r -> ingredients(r.ingredients).map { Shop.mainId(items, it.id) } }

    /**
     * Everything to write for a change to the plan or to recipes: a cooked meal that's changed, emptied
     * or unticked gives back what it took, and a deleted recipe leaves its meals still to cook empty.
     */
    fun writes(haveMeals: Map<String, Meal>, haveItems: Map<String, ShopItem>, today: String,
               mealChanges: List<Meal>, recipeChanges: List<Recipe> = emptyList()): List<Rec> {
        val gone = recipeChanges.filter { it.deleted }.map { it.id }.toSet()
        val meals = LinkedHashMap(mealChanges.associateBy { it.id })
        for (m in haveMeals.values)
            if (m.id !in meals && !m.deleted && m.kind == "cook" && !m.cooked && m.date >= today && m.recipeId in gone) meals[m.id] = m.copy(deleted = true)

        val items = LinkedHashMap<String, ShopItem>()
        for ((id, m) in meals.toList()) {
            val before = haveMeals[id]
            if (before == null || !before.cooked || before.deleted || (m.cooked && !m.deleted)) continue
            giveBack(before.used, haveItems, items)
            meals[id] = m.copy(cooked = false, used = emptyMap(), finished = false)
        }
        return recipeChanges + meals.values + items.values
    }

    /** Puts what a meal took back at home, into `items`. */
    private fun giveBack(used: Map<String, String>, haveItems: Map<String, ShopItem>, items: MutableMap<String, ShopItem>) {
        for ((usedId, amount) in used) {
            val id = Shop.mainId(haveItems, usedId)
            val it = (items[id] ?: haveItems[id])?.takeIf { x -> !x.deleted } ?: continue
            // "some" stays "some"
            if (it.stock != "") items[id] = it.copy(stock = Quantity.add(listOf(it.stock ?: "", amount)))
        }
    }

    /** Takes the ingredients of `doses` doses out of what's at home (`items` = already changed ones). */
    private fun cooked(p: Planned, doses: Int, haveItems: Map<String, ShopItem>, items: MutableMap<String, ShopItem> = LinkedHashMap()): List<Rec> {
        val used = LinkedHashMap<String, String>()
        for (g in p.recipe?.let { ingredients(it.ingredients) } ?: emptyList()) {
            val id = Shop.mainId(haveItems, g.id)
            val it = (items[id] ?: haveItems[id])?.takeIf { x -> !x.deleted } ?: continue
            val t = Quantity.take(it.stock, Quantity.scale(g.quantity, doses), it.sizes)
            if (t.used.isEmpty()) continue
            used[id] = Quantity.add(listOf(used[id] ?: "", t.used))
            items[id] = it.copy(stock = t.left)
        }
        return listOf(p.meal.copy(cooked = true, used = used, doses = doses, finished = false)) + items.values
    }

    const val MAX_DOSES = 99

    /**
     * Ticks a meal as cooked (its ingredients, all doses, come out of what's at home) or unticks it.
     * `doses` = how many you cooked; without it, what was planned. From then on the number is fixed.
     */
    fun tick(haveMeals: Map<String, Meal>, recipes: Map<String, Recipe>, haveItems: Map<String, ShopItem>, today: String, id: String, doses: Int? = null): List<Rec> {
        val p = plan(haveMeals.values, recipes)[id]?.takeIf { it.meal.kind == "cook" } ?: return emptyList()
        if (!p.meal.cooked) return cooked(p, doses ?: p.doses, haveItems)
        // back to automatic if that's the same number, so leftovers planned later still count
        val planned = p.doses.takeIf { it != p.autoDoses }
        return writes(haveMeals, haveItems, today, listOf(p.meal.copy(cooked = false, used = emptyMap(), doses = planned)))
    }

    /** Sets how many doses a meal has (null = automatic). Already cooked: what's at home is corrected too. */
    fun setDoses(haveMeals: Map<String, Meal>, recipes: Map<String, Recipe>, haveItems: Map<String, ShopItem>, id: String, doses: Int?): List<Rec> {
        val p = plan(haveMeals.values, recipes)[id]?.takeIf { it.meal.kind == "cook" } ?: return emptyList()
        if (!p.meal.cooked) return listOf(p.meal.copy(doses = doses))
        val n = doses ?: p.autoDoses
        if (n == p.doses) return emptyList()
        // the recipe is gone: nothing to work the difference out from
        if (p.recipe == null) return listOf(p.meal.copy(doses = n, finished = false))
        val items = LinkedHashMap<String, ShopItem>()
        giveBack(p.meal.used, haveItems, items)
        return cooked(p, n, haveItems, items)
    }

    // ---- leftovers -------------------------------------------------------------------

    private val newestFirst = Comparator<Planned> { a, b -> inOrder.compare(b.meal, a.meal) }

    /** What's in the fridge: cooked with 2 doses or more and not finished, newest first. */
    fun leftovers(plan: Map<String, Planned>): List<Planned> =
        plan.values.filter { it.meal.kind == "cook" && it.meal.cooked && !it.meal.finished && it.doses > 1 }.sortedWith(newestFirst)

    /** Meals still to cook can give leftovers for this many days. */
    private const val KEEPS_DAYS = 7L

    /**
     * What a meal could be leftovers of: what's in the fridge, and meals to be cooked in the week before
     * it. Newest first; breakfasts come last for a lunch or dinner, and the other way round.
     */
    fun leftoverChoices(plan: Map<String, Planned>, date: String, slot: String, today: String): List<Planned> {
        val target = new(date, slot)
        // yesterday's dinner may not be ticked yet
        val earliest = maxOf(Dates.addDays(date, -KEEPS_DAYS), Dates.addDays(today, -1))
        return (leftovers(plan) + plan.values.filter { it.meal.kind == "cook" && !it.meal.cooked && it.meal.date >= earliest })
            .filter { inOrder.compare(it.meal, target) < 0 }
            .sortedWith(compareBy<Planned> { (it.meal.slot == "breakfast") != (slot == "breakfast") }.then(newestFirst))
    }

    data class Place(val date: String, val slot: String, val planned: Planned?)

    /** Where leftovers can go: the meals of the next week that come after it and aren't cooked yet. */
    fun leftoverPlaces(plan: Map<String, Planned>, source: Meal, today: String): List<Place> =
        (0..KEEPS_DAYS).flatMap { i -> SLOTS.map { Place(Dates.addDays(today, i), it, plan[id(Dates.addDays(today, i), it)]) } }
            .filter { inOrder.compare(source, new(it.date, it.slot)) < 0 && it.planned?.meal?.cooked != true }

    /**
     * You finished the leftovers: off the list, and the meals after today that were going to use them
     * become empty. Today's stay: that may be when you finished them.
     */
    fun finish(haveMeals: Map<String, Meal>, recipes: Map<String, Recipe>, today: String, id: String): List<Meal> {
        val p = plan(haveMeals.values, recipes)[id]?.takeIf { it.meal.kind == "cook" } ?: return emptyList()
        return listOf(p.meal.copy(finished = true)) + p.again.filter { it.date > today }.map { it.copy(deleted = true) }
    }
}
