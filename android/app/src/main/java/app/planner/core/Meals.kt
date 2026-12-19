package app.planner.core

/**
 * The meal plan: breakfast, lunch and dinner per day, filled at random from your recipes, and what it
 * puts on the shopping list. Port of shared/src/meals.ts; same cases in MealsTest.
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

    /** `id` = the shopping item it goes on. */
    data class Ingredient(val id: String, val title: String, val quantity: String, val aisle: String)

    private val BULLET = Regex("^[-*•]\\s*")
    private val FRACTION = Regex("^(\\d+)/([1-9]\\d*)(?=\\s)")

    /** The recipe's lines: "- 1/2 onion" → Onion, 0.5. The same thing on two lines is added up. */
    fun ingredients(text: String): List<Ingredient> {
        val out = LinkedHashMap<String, Ingredient>()
        for (raw in text.split("\n")) {
            val line = FRACTION.replace(BULLET.replaceFirst(raw.trim(), "")) { m -> Quantity.round2(m.groupValues[1].toDouble() / m.groupValues[2].toDouble()) }
            val p = Shop.parse(line)
            if (p.title.isEmpty()) continue
            val id = Shop.id(p.title)
            val had = out[id]
            out[id] = Ingredient(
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
     * rest stays empty. `replace`: new random picks too, except the ones you chose and your marks.
     * Returns only the meals that change.
     */
    fun generate(meals: Map<String, Meal>, recipes: Collection<Recipe>, from: String, today: String, seed: String,
                 days: Int = PLAN_DAYS, replace: Boolean = false): List<Meal> {
        val end = Dates.addDays(from, days.toLong())
        val inStretch = { d: String -> d >= from && d < end }
        val all = live(recipes)
        fun replaced(m: Meal) = replace && m.kind == "cook" && !m.chosen && m.date >= today && inStretch(m.date)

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
                r != null -> new(date, slot).copy(recipeId = r.id, title = r.title, listed = had?.listed)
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
        return new(date, slot).copy(recipeId = r.id, title = r.title, listed = had?.listed)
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

    // ---- the shopping list -----------------------------------------------------------

    /**
     * Everything to write for a change to the plan or to recipes: the change itself, plus the shopping
     * list brought in line for the meals from today on. Each meal remembers what it has `listed`, so
     * what you bought or took off the list doesn't come back; only what changed is added or removed.
     */
    fun withShopping(haveMeals: Map<String, Meal>, haveRecipes: Map<String, Recipe>, haveItems: Map<String, ShopItem>,
                     today: String, now: Long, mealChanges: List<Meal> = emptyList(), recipeChanges: List<Recipe> = emptyList()): List<Rec> {
        val changedRecipes = recipeChanges.associateBy { it.id }
        val recipes = haveRecipes + changedRecipes
        val meals = HashMap(haveMeals)
        val outMeals = LinkedHashMap<String, Meal>()
        fun setMeal(m: Meal) { meals[m.id] = m; outMeals[m.id] = m }
        mealChanges.forEach(::setMeal)
        // a deleted recipe leaves its coming meals empty
        for (m in meals.values.toList())
            if (!m.deleted && m.kind == "cook" && m.date >= today && changedRecipes[m.recipeId]?.deleted == true) setMeal(m.copy(deleted = true))

        val items = LinkedHashMap<String, ShopItem>()
        fun item(id: String) = items[id] ?: haveItems[id]
        fun setNeed(it: ShopItem, meal: String, need: ShopNeed?) {
            val own = Shop.isOwn(it)
            val needs = if (need != null && need.doses > 0) it.needs + (meal to need) else it.needs - meal
            items[it.id] = it.copy(needs = needs, own = if (needs.isEmpty()) true else own, onList = it.onList && (needs.isNotEmpty() || own))
        }
        /** Doses more (or fewer) of an ingredient for a meal. */
        fun add(meal: String, g: Ingredient, doses: Int) {
            val it = item(g.id)
            if (doses < 0) {
                val need = it?.needs?.get(meal)
                if (it != null && need != null && it.onList && !it.inCart) setNeed(it, meal, need.copy(doses = need.doses + doses))
                return
            }
            val known = it?.takeIf { x -> !x.deleted }
            if (known != null && known.onList) {
                // in the cart but more is needed: back to "to buy"
                val back = known.copy(inCart = false, cartedAt = null, aisle = known.aisle.ifEmpty { g.aisle })
                return setNeed(back, meal, ShopNeed(g.quantity, (known.needs[meal]?.doses ?: 0) + doses))
            }
            val base = known ?: ShopItem(id = g.id, title = g.title, createdAt = now)
            items[g.id] = base.copy(
                aisle = base.aisle.ifEmpty { g.aisle }, onList = true, inCart = false, cartedAt = null, addedAt = now,
                needs = mapOf(meal to ShopNeed(g.quantity, doses)), own = false,
            )
        }
        /** Off the list for a meal, unless it's in the cart already. */
        fun drop(meal: String, id: String? = null) {
            for (key in if (id != null) listOf(id) else (haveItems.keys + items.keys)) {
                val it = item(key) ?: continue
                if (!it.deleted && meal in it.needs && !it.inCart) setNeed(it, meal, null)
            }
        }
        val parsed = HashMap<Recipe, List<Ingredient>>()
        fun ingredientsOf(r: Recipe?) = if (r == null) emptyList() else parsed.getOrPut(r) { ingredients(r.ingredients) }

        val plan = plan(meals.values, recipes)
        for (m in meals.values.filter { it.date >= today }.sortedWith(inOrder)) {
            val p = plan[m.id]
            val want = p?.recipe?.takeIf { m.kind == "cook" }?.let { Listed(it.id, p.doses) }
            var had = m.listed
            if (had != null && had.recipeId != want?.recipeId) {
                drop(m.id)
                had = null
            }
            val wanted = ingredientsOf(p?.recipe)
            if (had != null && had.recipeId in changedRecipes) {
                val before = ingredientsOf(haveRecipes[had.recipeId])
                for (b in before) if (wanted.none { it.id == b.id }) drop(m.id, b.id)
                for (n in wanted) {
                    val b = before.find { it.id == n.id }
                    val it = item(n.id)
                    val need = it?.needs?.get(m.id)
                    if (b == null) add(m.id, n, had.doses)
                    else if (b.quantity != n.quantity && it != null && need != null && !it.inCart) setNeed(it, m.id, need.copy(quantity = n.quantity))
                }
            }
            if (want != null) {
                val more = want.doses - (had?.doses ?: 0)
                if (more != 0) for (g in wanted) add(m.id, g, more)
            }
            if (m.listed != want) outMeals[m.id] = m.copy(listed = want)
        }
        return recipeChanges + outMeals.values + items.values
    }
}
