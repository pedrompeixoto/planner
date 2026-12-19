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
    private val FRACTION = Regex("^(\\d+)/([1-9]\\d*)(?=\\s)")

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
     * `title`: "Lasagne", "Leftovers: Lasagne", "Pizza". `doses`: how many times a cooked meal is eaten.
     * `recipe`: what to cook, or what's eaten again. `source`: the cooked meal leftovers repeat.
     */
    data class Planned(val meal: Meal, val title: String, val doses: Int, val recipe: Recipe?, val source: Meal?)

    /**
     * Every live meal by id. Leftovers repeat the nearest earlier lunch or dinner that was cooked (a
     * breakfast: the nearest earlier breakfast), which becomes one dose bigger.
     */
    fun plan(meals: Collection<Meal>, recipes: Map<String, Recipe>): Map<String, Planned> {
        val out = HashMap<String, Planned>()
        var breakfast: String? = null
        var main: String? = null
        for (meal in meals.filter { !it.deleted }.sortedWith(inOrder)) {
            val isBreakfast = meal.slot == "breakfast"
            out[meal.id] = when (meal.kind) {
                "cook" -> {
                    val r = meal.recipeId?.let { recipes[it] }?.takeIf { !it.deleted }
                    if (isBreakfast) breakfast = meal.id else main = meal.id
                    Planned(meal, r?.title ?: meal.title, 1, r, null)
                }
                "leftovers" -> {
                    val from = (if (isBreakfast) breakfast else main)?.let { out[it] }
                    if (from != null) out[from.meal.id] = from.copy(doses = from.doses + 1)
                    Planned(meal, if (from != null) "Leftovers: ${from.title}" else "Leftovers", 0, from?.recipe, from?.meal)
                }
                else -> Planned(meal, meal.note.ifEmpty { "Not cooking" }, 0, null, null)
            }
        }
        return out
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

    /** Everything the meals still to cook from today on need, added up, by shopping item. */
    fun needs(plan: Map<String, Planned>, today: String): Map<String, Shop.Ingredient> {
        val out = LinkedHashMap<String, Shop.Ingredient>()
        val parsed = HashMap<String, List<Shop.Ingredient>>()
        for (p in plan.values.sortedWith { a, b -> inOrder.compare(a.meal, b.meal) }) {
            if (p.meal.kind != "cook" || p.meal.cooked || p.meal.date < today || p.recipe == null) continue
            for (g in parsed.getOrPut(p.recipe.id) { ingredients(p.recipe.ingredients) }) {
                val had = out[g.id]
                out[g.id] = Shop.Ingredient(
                    g.id, had?.title ?: g.title, Quantity.add(listOf(had?.quantity ?: "", Quantity.scale(g.quantity, p.doses))),
                    had?.aisle?.ifEmpty { null } ?: g.aisle,
                )
            }
        }
        return out
    }

    /** The shopping items your recipes use: what's kept at home once bought. */
    fun items(recipes: Collection<Recipe>): Set<String> =
        recipes.filter { !it.deleted }.flatMapTo(HashSet()) { r -> ingredients(r.ingredients).map { it.id } }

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
            for ((item, amount) in before.used) {
                val it = (items[item] ?: haveItems[item])?.takeIf { x -> !x.deleted } ?: continue
                // "some" stays "some"
                if (it.stock != "") items[item] = it.copy(stock = Quantity.add(listOf(it.stock ?: "", amount)))
            }
            meals[id] = m.copy(cooked = false, used = emptyMap())
        }
        return recipeChanges + meals.values + items.values
    }

    /** Ticks a meal as cooked (its ingredients, all doses, come out of what's at home) or unticks it. */
    fun tick(haveMeals: Map<String, Meal>, recipes: Map<String, Recipe>, haveItems: Map<String, ShopItem>, today: String, id: String): List<Rec> {
        val p = plan(haveMeals.values, recipes)[id]?.takeIf { it.meal.kind == "cook" } ?: return emptyList()
        if (p.meal.cooked) return writes(haveMeals, haveItems, today, listOf(p.meal.copy(cooked = false, used = emptyMap())))
        val used = LinkedHashMap<String, String>()
        val items = ArrayList<ShopItem>()
        for (g in p.recipe?.let { ingredients(it.ingredients) } ?: emptyList()) {
            val it = haveItems[g.id]?.takeIf { x -> !x.deleted } ?: continue
            val t = Quantity.take(it.stock, Quantity.scale(g.quantity, p.doses))
            if (t.used.isEmpty()) continue
            used[g.id] = t.used
            items += it.copy(stock = t.left)
        }
        return listOf(p.meal.copy(cooked = true, used = used)) + items
    }
}
