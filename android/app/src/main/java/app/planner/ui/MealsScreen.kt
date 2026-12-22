package app.planner.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.planner.core.Dates
import app.planner.core.Meals
import app.planner.core.Quantity
import app.planner.core.Recipe
import app.planner.core.Shop
import app.planner.core.ShopItem
import kotlinx.coroutines.launch

private fun slotLabel(slot: String) = slot.replaceFirstChar { it.uppercase() }
private fun slotNames(r: Recipe) = Meals.SLOTS.filter { it in r.slots }.joinToString(", ", transform = ::slotLabel)

/** Meals: the plan, the shopping list it feeds, what's at home, and the recipes it picks from. */
@Composable
fun MealsScreen(app: AppState) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp).clip(RoundedCornerShape(12.dp)).background(t.surface).padding(3.dp),
        ) {
            MealsTab.entries.forEach { tab ->
                val on = app.mealsTab == tab
                Text(
                    tab.label, textAlign = TextAlign.Center, fontSize = 14.sp,
                    color = if (on) t.text else t.muted, fontWeight = if (on) FontWeight.Medium else FontWeight.Normal,
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (on) t.raised else t.surface)
                        .clickable { app.mealsTab = tab }
                        .padding(vertical = 9.dp),
                )
            }
        }
        Box(Modifier.weight(1f)) {
            when (app.mealsTab) {
                MealsTab.PLAN -> PlanTab(app)
                MealsTab.SHOPPING -> ShopScreen(app)
                MealsTab.HOME -> HomeTab(app)
                MealsTab.RECIPES -> RecipesTab(app)
            }
        }
    }
    app.recipeOpen?.let { id -> snap.recipes[id]?.takeIf { !it.deleted }?.let { r -> RecipeSheet(app, r) { app.recipeOpen = null } } }
}

// ---- the plan ------------------------------------------------------------------------

/** A block per day with its three meals, from today to two weeks after this one. Tap a meal to change it. */
@Composable
private fun PlanTab(app: AppState) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    val plan = remember(snap.meals, snap.recipes) { Meals.plan(snap.meals.values, snap.recipes) }
    var earlier by remember { mutableIntStateOf(0) } // weeks before this one to show
    var open by remember { mutableStateOf<Pair<String, String>?>(null) }
    var generating by remember { mutableStateOf(false) }
    val thisWeek = Dates.startOfWeek(app.today)

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            val last = plan.values.maxOfOrNull { it.meal.date }?.takeIf { it >= app.today }
            Text(if (last != null) "Planned to ${shortDate(last)}" else "Nothing planned yet", Modifier.weight(1f), color = t.muted, fontSize = 13.sp)
            if (earlier < 8) TextButton(onClick = { earlier++ }) { Text("Earlier", color = t.muted) }
            TextButton(onClick = { generating = true }) { Text("Generate", color = t.accent) }
        }
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(bottom = LocalDockInset.current)) {
            // yesterday's dinner is often ticked the morning after
            val yesterday = Dates.addDays(app.today, -1)
            if (earlier == 0 && Meals.SLOTS.any { s -> plan[Meals.id(yesterday, s)]?.let { it.meal.kind == "cook" && !it.meal.cooked } == true })
                item(key = "yesterday") { DayMeals(app, yesterday, plan) { slot -> open = yesterday to slot } }
            for (w in -earlier..2) {
                val monday = Dates.addDays(thisWeek, w * 7L)
                item(key = "week:$monday") {
                    val planned = (0L..6L).any { d -> Meals.SLOTS.any { Meals.id(Dates.addDays(monday, d), it) in plan } }
                    val missing = if (planned) Meals.describeEmpty(Meals.empty(snap.meals, monday, 7, app.today)) else ""
                    Column {
                        SectionTitle(when (w) { 0 -> "This week"; 1 -> "Next week"; else -> shortDate(monday) + " – " + shortDate(Dates.addDays(monday, 6)) })
                        if (missing.isNotEmpty()) Text("$missing: add more recipes", Modifier.padding(start = 16.dp, bottom = 4.dp), color = t.accent, fontSize = 12.sp)
                    }
                }
                val days = (0L..6L).map { Dates.addDays(monday, it) }.filter { w != 0 || earlier > 0 || it >= app.today }
                items(days, key = { it }) { date -> DayMeals(app, date, plan) { slot -> open = date to slot } }
            }
        }
    }
    open?.let { (date, slot) -> MealSheet(app, date, slot) { open = null } }
    if (generating) GenerateDialog(app) { generating = false }
}

@Composable
private fun DayMeals(app: AppState, date: String, plan: Map<String, Meals.Planned>, onOpen: (String) -> Unit) {
    val t = LocalTokens.current
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp).clip(RoundedCornerShape(12.dp)).background(t.surface).padding(vertical = 6.dp),
    ) {
        Text(
            when (date) { app.today -> "Today"; Dates.addDays(app.today, -1) -> "Yesterday"; else -> shortDate(date) }, Modifier.padding(horizontal = 14.dp, vertical = 4.dp),
            color = if (date == app.today) t.accent else t.muted, fontSize = 12.sp, fontWeight = FontWeight.SemiBold,
        )
        Meals.SLOTS.forEach { slot ->
            val p = plan[Meals.id(date, slot)]
            Row(
                Modifier.fillMaxWidth().clickable { onOpen(slot) }.heightIn(min = 40.dp).padding(horizontal = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(slotLabel(slot), Modifier.width(78.dp), color = t.muted, fontSize = 12.sp)
                Text(
                    p?.title ?: "—", Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis, fontSize = 15.sp,
                    color = if (p?.meal?.kind == "cook" && !p.meal.cooked) t.text else t.muted,
                    textDecoration = if (p?.meal?.cooked == true) TextDecoration.LineThrough else null,
                )
                if (p != null && p.doses > 1) Text("${p.doses} doses", color = t.accent, fontSize = 12.sp)
                if (p?.meal?.kind == "cook" && (date <= app.today || p.meal.cooked)) CheckBox(p.meal.cooked, { app.toggleCooked(p.meal.id) })
            }
        }
    }
}

/** Where the two weeks start, then fill what's empty or pick new random meals. */
@Composable
private fun GenerateDialog(app: AppState, onClose: () -> Unit) {
    val t = LocalTokens.current
    var from by remember { mutableStateOf(Dates.addDays(Dates.startOfWeek(app.today), 7)) }
    var picking by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Plan two weeks") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("From", Modifier.padding(end = 12.dp))
                    OutlinedButton(onClick = { picking = true }) { Text(shortDate(from)) }
                }
                Text(
                    "Fill empty keeps everything already planned. Regenerate also picks new random meals; the ones you chose, leftovers and meals out stay.",
                    color = t.muted, fontSize = 13.sp,
                )
            }
        },
        confirmButton = {
            Row {
                TextButton(onClick = { onClose(); app.generateMeals(from, replace = true) }) { Text("Regenerate") }
                TextButton(onClick = { onClose(); app.generateMeals(from, replace = false) }) { Text("Fill empty") }
            }
        },
        dismissButton = { TextButton(onClick = onClose) { Text("Cancel") } },
    )
    if (picking) DateDialog(from, { picking = false }) { from = it; picking = false }
}

/** One meal: what to cook and how, and everything it can be changed to. Changes apply at once. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun MealSheet(app: AppState, date: String, slot: String, onClose: () -> Unit) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    val p = remember(snap.meals, snap.recipes) { Meals.plan(snap.meals.values, snap.recipes)[Meals.id(date, slot)] }
    val kind = p?.meal?.kind
    var query by remember { mutableStateOf("") }
    var note by remember { mutableStateOf(p?.meal?.note ?: "") }
    /** choosing what it's leftovers of, instead of a recipe */
    var picking by remember { mutableStateOf(false) }
    val sources = remember(snap.meals, snap.recipes, app.today) {
        Meals.leftoverChoices(Meals.plan(snap.meals.values, snap.recipes), date, slot, app.today)
    }
    val sheet = rememberBottomSheetState(SheetValue.Hidden, enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded))
    fun saveNote() {
        if (kind == "out" && note.trim() != p.meal.note) app.setMeal(date, slot, "note") { it.copy(kind = "out", note = note.trim()) }
    }
    ModalBottomSheet(onDismissRequest = { saveNote(); onClose() }, sheetState = sheet, containerColor = t.surface) {
        Column(
            Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("${slotLabel(slot)} · ${shortDate(date)}", color = t.muted, fontSize = 13.sp)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(p?.title ?: "Nothing planned", fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
                if (p != null && p.doses > 1) Text("  ${p.doses} doses", color = t.accent, fontSize = 14.sp)
            }
            if (kind == "cook") Row(Modifier.fillMaxWidth().clickable { app.tick(p.meal.id) }, verticalAlignment = Alignment.CenterVertically) {
                CheckBox(p.meal.cooked, { app.tick(p.meal.id) })
                Text("Cooked: take its ingredients out of what's at home", Modifier.padding(start = 6.dp), fontSize = 14.sp)
            }
            if (kind == "cook") DosesRow(app, p)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(false, { app.reroll(date, slot) }, { Text("Random") })
                FilterChip(kind == "leftovers", {
                    if (sources.size == 1) app.eatAgain(date, slot, sources[0].meal.id) else picking = !picking
                }, { Text("Leftovers") })
                FilterChip(kind == "out", { note = ""; app.setMeal(date, slot, "not cooking") { it.copy(kind = "out") } }, { Text("Not cooking") })
                if (p != null) FilterChip(false, { app.commitMeals("emptied", listOf(p.meal.copy(deleted = true)), undoable = false) }, { Text("Empty") })
            }
            if (kind == "out") OutlinedTextField(
                note, { note = it }, Modifier.fillMaxWidth(), label = { Text("Note") }, placeholder = { Text("e.g. Pizza") }, singleLine = true,
            )
            if (kind == "leftovers" && p.source == null) Text("The meal it was left over from is gone. Tap Leftovers to pick another.", color = t.muted, fontSize = 13.sp)
            if (kind == "cook" && p.recipe != null) {
                val r = p.recipe
                Meals.ingredients(r.ingredients).forEach { g ->
                    Row {
                        Text(g.title, Modifier.weight(1f), fontSize = 15.sp)
                        Text(Quantity.scale(g.quantity, p.doses), color = t.muted, fontSize = 13.sp, fontFamily = Mono)
                    }
                }
                if (r.steps.isNotEmpty()) Text(r.steps, fontSize = 14.sp, lineHeight = 21.sp)
                TextButton(onClick = { onClose(); app.recipeOpen = r.id }) { Text("Edit recipe", color = t.muted) }
            }
            if (picking) {
                Text(if (sources.isEmpty()) "Nothing is cooked before this meal." else "Leftovers of", color = t.muted, fontSize = 13.sp)
                sources.forEach { s ->
                    Row(Modifier.fillMaxWidth().clickable { app.eatAgain(date, slot, s.meal.id); onClose() }.padding(vertical = 10.dp)) {
                        Text(s.title, Modifier.weight(1f), fontSize = 15.sp, color = if (s.meal.id == p?.source?.id) t.accent else t.text)
                        Text((if (s.meal.cooked) "${s.doses} doses, cooked " else "to cook ") + shortDate(s.meal.date), color = t.muted, fontSize = 12.sp)
                    }
                }
                return@Column
            }
            OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth(), label = { Text("Cook something else") }, singleLine = true)
            val q = Shop.normalize(query)
            // only the recipes that suit this meal
            val choices = snap.recipes.values.filter { !it.deleted && slot in it.slots && q in Shop.normalize(it.title) }
                .sortedBy { it.title.lowercase() }
            if (choices.isEmpty()) Text("No recipe for this meal found. Add one, or tick this meal on a recipe, under Recipes.", color = t.muted, fontSize = 13.sp)
            choices.forEach { r ->
                Row(
                    Modifier.fillMaxWidth().clickable {
                        app.setMeal(date, slot, "meal") { it.copy(recipeId = r.id, title = r.title, chosen = true) }
                        onClose()
                    }.padding(vertical = 10.dp),
                ) {
                    Text(r.title, Modifier.weight(1f), fontSize = 15.sp, color = if (kind == "cook" && r.id == p.recipe?.id) t.accent else t.text)
                    Text(slotNames(r), color = t.muted, fontSize = 12.sp)
                }
            }
        }
    }
}

// ---- recipes -------------------------------------------------------------------------

@Composable
private fun RecipesTab(app: AppState) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    val recipes = remember(snap.recipes) { snap.recipes.values.filter { !it.deleted }.sortedBy { it.title.lowercase() } }
    val planned = remember(snap.meals, app.today) {
        snap.meals.values.filter { !it.deleted && it.recipeId != null && it.date >= app.today }.groupingBy { it.recipeId }.eachCount()
    }
    if (recipes.isEmpty()) Text(
        "No recipes yet. Tap + to add one. The plan picks from them at random, at most 3 times each in two weeks: " +
            "5 breakfast recipes and 10 for lunch and dinner fill a whole plan.",
        color = t.muted, fontSize = 14.sp, modifier = Modifier.fillMaxWidth().clickable { app.quickAddPrefill = "" }.padding(16.dp),
    ) else LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(top = 4.dp, bottom = LocalDockInset.current)) {
        // a recipe that suits several meals is listed under each
        for (slot in Meals.SLOTS + null) {
            val group = recipes.filter { if (slot != null) slot in it.slots else it.slots.isEmpty() }
            if (group.isEmpty()) continue
            item(key = "slot:$slot") { SectionTitle(slot?.let(::slotLabel) ?: "No meal: never picked") }
            items(group, key = { "$slot:${it.id}" }) { r ->
                Row(
                    Modifier.fillMaxWidth().clickable { app.recipeOpen = r.id }.heightIn(min = 48.dp).padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(r.title, Modifier.weight(1f), fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    val n = planned[r.id] ?: 0
                    val info = if (r.ingredients.isBlank()) "no ingredients" else if (n > 0) "planned $n×" else ""
                    if (info.isNotEmpty()) Text(info, color = t.muted, fontSize = 12.sp)
                }
        }
        }
    }
}

/** A recipe: name, meals, ingredients for one dose, steps. Saved when it closes. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun RecipeSheet(app: AppState, r: Recipe, onClose: () -> Unit) {
    val t = LocalTokens.current
    var title by remember(r.id) { mutableStateOf(r.title) }
    var slots by remember(r.id) { mutableStateOf(r.slots) }
    var ingredients by remember(r.id) { mutableStateOf(r.ingredients) }
    var steps by remember(r.id) { mutableStateOf(r.steps) }
    val sheet = rememberBottomSheetState(SheetValue.Hidden, enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded))
    fun save() {
        onClose()
        val next = r.copy(title = title.trim().ifEmpty { r.title }, slots = slots, ingredients = ingredients.trim(), steps = steps.trim())
        if (next != r) app.commitMeals("saved", recipes = listOf(next), undoable = false)
    }
    ModalBottomSheet(onDismissRequest = { save() }, sheetState = sheet, containerColor = t.surface) {
        Column(
            Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            OutlinedTextField(title, { title = it }, Modifier.fillMaxWidth(), label = { Text("Recipe") }, singleLine = true)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Meals.SLOTS.forEach { s ->
                    FilterChip(s in slots, { slots = Meals.SLOTS.filter { x -> if (x == s) x !in slots else x in slots } }, { Text(slotLabel(s)) })
                }
            }
            OutlinedTextField(
                ingredients, { ingredients = it }, Modifier.fillMaxWidth(), minLines = 5,
                label = { Text("Ingredients for one dose: quantity, ingredient") }, placeholder = { Text("500 g, flour #baking\n2 cans, tomatoes\nsalt") },
            )
            val read = Meals.ingredients(ingredients).joinToString(" · ") { listOf(it.quantity, it.title).filter(String::isNotEmpty).joinToString(", ") }
            if (read.isNotEmpty()) Text(read, color = t.muted, fontSize = 12.sp)
            OutlinedTextField(steps, { steps = it }, Modifier.fillMaxWidth(), minLines = 5, label = { Text("Steps") })
            Row(verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = {
                    onClose()
                    app.scope.launch {
                        val s = app.repo.state.value
                        val n = s.meals.values.count { !it.deleted && it.recipeId == r.id && it.date >= app.today }
                        val also = if (n > 0) " and empty $n planned ${if (n == 1) "meal" else "meals"}" else ""
                        if (app.confirmDelete("Delete \"${r.title}\"$also?") == AppState.Answer.CONFIRM)
                            app.commitMeals("deleted ${r.title}", recipes = listOf(r.copy(deleted = true)))
                    }
                }) { Text("Delete", color = t.danger) }
                Spacer(Modifier.weight(1f))
                Button(onClick = { save() }) { Text("Save") }
            }
        }
    }
}

/** − 2 + */
@Composable
private fun DosesStepper(doses: Int, onChange: (Int) -> Unit) {
    val t = LocalTokens.current
    Row(verticalAlignment = Alignment.CenterVertically) {
        TextButton(onClick = { onChange(doses - 1) }, enabled = doses > 1) { Text("−", fontSize = 20.sp) }
        Text("$doses", Modifier.width(28.dp), textAlign = TextAlign.Center, fontSize = 16.sp, fontFamily = Mono, color = t.text)
        TextButton(onClick = { onChange(doses + 1) }, enabled = doses < Meals.MAX_DOSES) { Text("+", fontSize = 20.sp) }
    }
}

/** How many doses a meal has. Until you say, it's automatic. */
@Composable
private fun DosesRow(app: AppState, p: Meals.Planned) {
    val t = LocalTokens.current
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(if (p.meal.cooked) "Doses cooked" else "Doses to cook", fontSize = 15.sp)
            if (p.meal.cooked) Text("Changing it corrects what's at home", color = t.muted, fontSize = 12.sp)
            else if (p.meal.doses == null) Text("Automatic: 2 once leftovers are planned", color = t.muted, fontSize = 12.sp)
            else Text("Back to automatic", Modifier.clickable { app.setDoses(p.meal.id, null) }, color = t.accent, fontSize = 12.sp)
        }
        DosesStepper(p.doses) { app.setDoses(p.meal.id, it) }
    }
}

/** Asked when a meal is ticked: how many doses were cooked. More than one = leftovers in At home. */
@Composable
fun CookedDialog(app: AppState, id: String, onClose: () -> Unit) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    val p = remember(id) { Meals.plan(snap.meals.values, snap.recipes)[id] } ?: return
    var doses by remember(id) { mutableIntStateOf(p.doses) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(p.title) },
        text = {
            Column {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Doses cooked", Modifier.weight(1f))
                    DosesStepper(doses) { doses = it }
                }
                Text(if (doses > 1) "The leftovers go to At home." else "No leftovers.", color = t.muted, fontSize = 13.sp)
            }
        },
        confirmButton = { TextButton(onClick = { onClose(); app.tick(id, doses) }) { Text("Cooked") } },
        dismissButton = { TextButton(onClick = onClose) { Text("Cancel") } },
    )
}

// ---- at home -------------------------------------------------------------------------

/** Leftovers until you say they're finished, and ingredients in stock: buying one puts it here, ticking a meal as cooked takes it out. */
@Composable
private fun HomeTab(app: AppState) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    val aisles = remember(snap.shopItems) { Shop.home(snap.shopItems.values) }
    val needs = remember(snap.meals, snap.recipes, snap.shopItems, app.today) { snap.needs(app.today) }
    val plan = remember(snap.meals, snap.recipes) { Meals.plan(snap.meals.values, snap.recipes) }
    val left = remember(plan) { Meals.leftovers(plan) }
    var editing by remember { mutableStateOf<String?>(null) }
    var open by remember { mutableStateOf<String?>(null) }
    if (aisles.isEmpty() && left.isEmpty()) Text(
        "Nothing here yet. Tap + to add what you have: \"1 kg rice\", or just \"salt\". Ingredients you buy land here when you clear the cart, " +
            "and ticking a meal as cooked takes them out. The shopping list only asks for what's missing.",
        color = t.muted, fontSize = 14.sp, modifier = Modifier.fillMaxWidth().clickable { app.quickAddPrefill = "" }.padding(16.dp),
    ) else LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = LocalDockInset.current)) {
        if (left.isNotEmpty()) {
            item(key = "leftovers") { SectionTitle("Leftovers") }
            items(left, key = { it.meal.id }) { p ->
                Row(
                    Modifier.fillMaxWidth().clickable { open = p.meal.id }.heightIn(min = 54.dp).padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(p.title, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        val n = p.again.size
                        Text("cooked ${shortDate(p.meal.date)}" + if (n > 0) " · in $n ${if (n == 1) "meal" else "meals"}" else "", color = t.muted, fontSize = 12.sp)
                    }
                    Text("${p.doses} doses", color = t.accent, fontSize = 13.sp)
                }
            }
        }
        aisles.forEach { a ->
            item(key = "aisle:" + a.name) { SectionTitle(a.name.ifEmpty { "Other" }) }
            items(a.items, key = { it.id }) { item ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .background(if (app.highlight == item.id) t.accentSoft else t.bg)
                        .clickable { editing = item.id }
                        .heightIn(min = 48.dp)
                        .padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(item.title, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        val need = needs[item.id]?.quantity ?: ""
                        if (need.isNotEmpty()) Text("meals need $need", color = t.muted, fontSize = 12.sp)
                    }
                    Text(item.stock.orEmpty().ifEmpty { "some" }, color = t.muted, fontSize = 13.sp, fontFamily = Mono)
                }
            }
        }
    }
    editing?.let { id -> snap.shopItems[id]?.takeIf { !it.deleted && it.stock != null }?.let { HomeSheet(app, it, id in needs) { editing = null } } }
    open?.let { id -> left.find { it.meal.id == id }?.let { p -> LeftoversSheet(app, p, plan) { open = null } } }
}

/** Leftovers: how many doses were cooked, coming meals to put them in, or that they're finished. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun LeftoversSheet(app: AppState, p: Meals.Planned, plan: Map<String, Meals.Planned>, onClose: () -> Unit) {
    val t = LocalTokens.current
    val sheet = rememberBottomSheetState(SheetValue.Hidden, enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded))
    ModalBottomSheet(onDismissRequest = onClose, sheetState = sheet, containerColor = t.surface) {
        Column(
            Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("Leftovers · cooked ${shortDate(p.meal.date)}", color = t.muted, fontSize = 13.sp)
            Text(p.title, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
            DosesRow(app, p)
            OutlinedButton(onClick = { onClose(); app.finishLeftovers(p) }) { Text("Finished") }
            Text("Add to a meal", color = t.muted, fontSize = 13.sp)
            Meals.leftoverPlaces(plan, p.meal, app.today).forEach { x ->
                val here = x.planned?.source?.id == p.meal.id
                Row(
                    Modifier.fillMaxWidth().clickable { if (!here) app.eatAgain(x.date, x.slot, p.meal.id) }.padding(vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("${if (x.date == app.today) "Today" else shortDate(x.date)} · ${slotLabel(x.slot)}", Modifier.weight(1f), fontSize = 15.sp, color = if (here) t.accent else t.text)
                    Text(x.planned?.title ?: "empty", color = if (here) t.accent else t.muted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

/** What's left of something, how it's sold, or that it's gone. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HomeSheet(app: AppState, item: ShopItem, needed: Boolean, onClose: () -> Unit) {
    val t = LocalTokens.current
    var stock by remember { mutableStateOf(item.stock ?: "") }
    var pack by remember { mutableStateOf(item.pack) }
    var aisle by remember { mutableStateOf(item.aisle) }
    val sheet = rememberBottomSheetState(SheetValue.Hidden, enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded))
    fun save() {
        onClose()
        val next = Shop.setPack(if (stock.trim() != item.stock) Shop.setStock(item, stock) else item, pack).copy(aisle = aisle.trim())
        if (next != item) app.repo.commit(listOf(next), "at home")
    }
    ModalBottomSheet(onDismissRequest = { save() }, sheetState = sheet, containerColor = t.surface) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(item.title, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(stock, { stock = it }, Modifier.weight(1f), label = { Text("Left at home") }, placeholder = { Text("some") }, singleLine = true)
                OutlinedTextField(pack, { pack = it }, Modifier.weight(1f), label = { Text("Sold in packs of") }, placeholder = { Text("e.g. 1 kg") }, singleLine = true)
            }
            OutlinedTextField(aisle, { aisle = it }, Modifier.fillMaxWidth(), label = { Text("Aisle") }, singleLine = true)
            Row(verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = {
                    onClose()
                    app.commit(listOf(Shop.setStock(item, null)), "${item.title} gone" + if (needed) ", back on the shopping list" else "")
                }) { Text("Gone", color = t.danger) }
                Spacer(Modifier.weight(1f))
                Button(onClick = { save() }) { Text("Save") }
            }
            Text("Gone: finished, or it went bad. If coming meals need it, it goes back on the shopping list.", color = t.muted, fontSize = 12.sp)
            SeparateButtons(app, item.id, onClose)
        }
    }
}

/** Today's meals under the habits: tick what's cooked, tap a name → the plan. */
@Composable
fun TodayMeals(app: AppState) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    val meals = remember(snap.meals, snap.recipes, app.today) {
        val plan = Meals.plan(snap.meals.values, snap.recipes)
        Meals.SLOTS.mapNotNull { plan[Meals.id(app.today, it)] }
    }
    if (meals.isEmpty()) return
    SectionTitle("Meals")
    meals.forEach { p ->
        Row(Modifier.fillMaxWidth().padding(start = 8.dp, end = 16.dp).heightIn(min = 40.dp), verticalAlignment = Alignment.CenterVertically) {
            if (p.meal.kind == "cook") CheckBox(p.meal.cooked, { app.toggleCooked(p.meal.id) }) else Spacer(Modifier.width(36.dp))
            Row(Modifier.weight(1f).clickable { app.openMeals(MealsTab.PLAN) }.padding(start = 6.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(slotLabel(p.meal.slot), Modifier.width(78.dp), color = t.muted, fontSize = 12.sp)
                Text(
                    p.title, maxLines = 1, overflow = TextOverflow.Ellipsis, fontSize = 15.sp,
                    color = if (p.meal.kind == "cook" && !p.meal.cooked) t.text else t.muted,
                    textDecoration = if (p.meal.cooked) TextDecoration.LineThrough else null,
                )
            }
        }
    }
}
