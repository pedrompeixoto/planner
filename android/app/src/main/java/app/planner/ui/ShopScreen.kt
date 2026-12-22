package app.planner.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SheetValue
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberBottomSheetState
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.planner.R
import app.planner.core.Quantity
import app.planner.core.Shop
import dev.chrisbanes.haze.HazeState

/**
 * The shopping list: to buy, aisle by aisle, then what's in the cart. Tap a row to put it in the cart
 * (in the store, one tap), long-press for its sheet, swipe left to take it off the list. Same rules as
 * the web (shared/src/shop.ts, core/Shop.kt).
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ShopScreen(app: AppState) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    val needs = remember(snap.meals, snap.recipes, snap.shopItems, app.today) { snap.needs(app.today) }
    val v = remember(snap.shopItems, needs) { Shop.view(snap.shopItems.values, needs) }
    var editing by remember { mutableStateOf<String?>(null) }
    var menu by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf<Shop.Row?>(null) }
    /** What the planned meals miss would come straight back, so it's only taken off if it's at home already. */
    val remove = { r: Shop.Row -> if (r.missing != null) asking = r else app.commit(listOf(Shop.remove(r.item)), "removed ${r.title}") }
    val now = { app.repo.now() }
    val ai = app.shopAi

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(if (v.toBuy > 0) "${v.toBuy} to buy" else "Nothing to buy", Modifier.weight(1f), color = t.muted, fontSize = 13.sp)
            if (v.toBuy > 0) TextButton(onClick = { ai.review() }, enabled = ai.asking == null) {
                Text(
                    when {
                        ai.asking == ShopAi.Asking.REVIEW -> "Reviewing…"
                        ai.suggestions.isNotEmpty() -> "Open review (${ai.suggestions.size})"
                        else -> "Review list"
                    },
                    color = t.muted,
                )
            }
            Box {
                IconButton(onClick = { menu = true }) { Icon(painterResource(R.drawable.ic_more), "More", tint = t.muted) }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = t.surface) {
                    DropdownMenuItem(
                        text = { Text("Clear the cart (${v.cart.size})") }, enabled = v.cart.isNotEmpty(),
                        onClick = { menu = false; app.commit(Shop.clearCart(snap.shopItems.values, app.ingredientIds()), "cart cleared") },
                    )
                    DropdownMenuItem(
                        text = { Text("Uncheck all") }, enabled = v.cart.isNotEmpty(),
                        onClick = { menu = false; app.commit(Shop.uncheckAll(snap.shopItems.values), "unchecked") },
                    )
                }
            }
        }
        if (v.toBuy == 0 && v.cart.isEmpty()) Text(
            "The list is empty. Tap + and type what you need: \"2 milk\", \"500g flour\", \"batteries #hardware\". " +
                "What you've bought before is suggested as you type.",
            color = t.muted, fontSize = 14.sp,
            modifier = Modifier.fillMaxWidth().clickable { app.quickAddPrefill = "" }.padding(16.dp),
        )
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(bottom = LocalDockInset.current)) {
            v.aisles.forEach { a ->
                item(key = "aisle:" + a.name) {
                    if (a.name.isNotEmpty()) SectionTitle(a.name)
                    else Row(Modifier.fillMaxWidth().padding(end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.weight(1f)) { SectionTitle("Other") }
                        TextButton(onClick = { ai.organize() }, Modifier.padding(top = 8.dp), enabled = ai.asking == null) {
                            Text(if (ai.asking == ShopAi.Asking.AISLES) "Organizing…" else "Organize with AI", color = t.muted)
                        }
                    }
                }
                items(a.items, key = { it.id }) { ShopRow(app, it, Modifier.animateItem(), onLong = { editing = it.id }, onRemove = remove) { app.repo.commit(listOf(Shop.toggleCart(it.item, now(), it.amount)), "in the cart") } }
            }
            if (v.cart.isNotEmpty()) {
                item(key = "cart") {
                    Row(Modifier.fillMaxWidth().padding(end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.weight(1f)) { SectionTitle("In the cart (${v.cart.size})") }
                        TextButton(onClick = { app.commit(Shop.clearCart(snap.shopItems.values, app.ingredientIds()), "cart cleared") }, Modifier.padding(top = 8.dp)) {
                            Text("Clear", color = t.muted)
                        }
                    }
                }
                items(v.cart, key = { it.id }) { ShopRow(app, it, Modifier.animateItem(), onLong = { editing = it.id }, onRemove = remove) { app.repo.commit(listOf(Shop.toggleCart(it.item, now(), it.amount)), "back on the list") } }
            }
        }
    }
    editing?.let { id -> Shop.row(snap.shopItems[id], needs[id])?.let { ShopSheet(app, it, remove) { editing = null } } }
    if (ai.open) ReviewSheet(app)
    asking?.let { r ->
        AlertDialog(
            onDismissRequest = { asking = null },
            text = { Text("The planned meals need ${r.title}${if (r.missing.isNullOrEmpty()) "" else " (${r.missing})"}. Have it at home already?", fontSize = 16.sp) },
            confirmButton = { TextButton(onClick = { asking = null; app.commit(listOf(Shop.haveAtHome(r)), "${r.title}: at home") }) { Text("Have it") } },
            dismissButton = { TextButton(onClick = { asking = null }) { Text("Keep on the list") } },
        )
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ShopRow(app: AppState, row: Shop.Row, modifier: Modifier, onLong: () -> Unit, onRemove: (Shop.Row) -> Unit, onToggle: () -> Unit) {
    val t = LocalTokens.current
    val it = row.item
    val current by rememberUpdatedState(row)
    val swipe = rememberSwipeToDismissBoxState()
    // a swipe left takes it off the list (Undo in the snackbar); the row springs back for the next one
    LaunchedEffect(swipe.settledValue) {
        if (swipe.settledValue == SwipeToDismissBoxValue.EndToStart) {
            onRemove(current)
            swipe.reset()
        }
    }
    SwipeToDismissBox(
        state = swipe,
        enableDismissFromStartToEnd = false,
        onDismiss = {}, // handled above
        backgroundContent = {
            Box(Modifier.fillMaxSize().background(t.dangerSoft).padding(horizontal = 20.dp), contentAlignment = Alignment.CenterEnd) {
                Text("remove", color = t.danger)
            }
        },
        modifier = modifier,
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .background(if (app.highlight == it.id) t.accentSoft else t.bg)
                .combinedClickable(onClick = onToggle, onLongClick = onLong)
                .heightIn(min = 48.dp)
                .padding(start = 16.dp, end = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .size(20.dp)
                    .clip(CircleShape)
                    .background(if (it.inCart) t.muted else t.bg)
                    .border(1.6.dp, t.muted, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                if (it.inCart) Canvas(Modifier.size(11.dp)) {
                    val w = size.width
                    val sw = 2.2.dp.toPx()
                    drawLine(t.bg, Offset(w * 0.12f, w * 0.55f), Offset(w * 0.42f, w * 0.82f), sw, cap = StrokeCap.Round)
                    drawLine(t.bg, Offset(w * 0.42f, w * 0.82f), Offset(w * 0.9f, w * 0.18f), sw, cap = StrokeCap.Round)
                }
            }
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    it.title, maxLines = 1, overflow = TextOverflow.Ellipsis, fontSize = 16.sp,
                    color = if (it.inCart) t.muted else t.text,
                    textDecoration = if (it.inCart) TextDecoration.LineThrough else null,
                )
                if (it.note.isNotEmpty()) Text(it.note, color = t.muted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (!it.inCart && !row.missing.isNullOrEmpty() && row.missing != row.amount)
                Text("need ${row.missing}", color = t.muted, fontSize = 12.sp, modifier = Modifier.padding(start = 8.dp))
            if (row.amount.isNotEmpty()) Text(row.amount, color = t.muted, fontSize = 13.sp, fontFamily = Mono, modifier = Modifier.padding(start = 8.dp))
        }
    }
}

/** Long-press: name, quantity, pack size, aisle (chips of the ones in use), note; remove or forget. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun ShopSheet(app: AppState, row: Shop.Row, onRemove: (Shop.Row) -> Unit, onClose: () -> Unit) {
    val it = row.item
    val planned = row.missing != null
    val t = LocalTokens.current
    val all = app.repo.state.value.shopItems.values
    var title by remember { mutableStateOf(it.title) }
    var quantity by remember { mutableStateOf(Shop.rowQuantity(row)) }
    var pack by remember { mutableStateOf(it.pack) }
    val sizesWere = remember { Quantity.describe(it.sizes) }
    var sizes by remember { mutableStateOf(sizesWere) }
    val readSizes = if (sizes.trim() == sizesWere) Quantity.Read(true, it.sizes) else Quantity.parseSizes(sizes, it.sizes)
    var aisle by remember { mutableStateOf(it.aisle) }
    var note by remember { mutableStateOf(it.note) }
    val aisles = remember { Shop.aisles(all) }
    val sheet = rememberBottomSheetState(SheetValue.Hidden, enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded))
    fun save() {
        onClose()
        val q = quantity.trim()
        val fields = Shop.setPack(if (q != Shop.rowQuantity(row)) Shop.setRowQuantity(row, q, app.repo.now()) else it, pack).copy(
            aisle = aisle.trim(), note = note.trim(),
            sizes = if (readSizes.ok) readSizes.sizes else it.sizes, // half-typed: as it was
        )
        val renamed = if (title.trim() != it.title) Shop.rename(fields, title, app.repo.state.value.shopItems) else emptyList()
        val out = renamed.ifEmpty { if (fields != it) listOf(fields) else emptyList() }
        if (out.isNotEmpty()) app.repo.commit(out, "saved")
    }
    ModalBottomSheet(onDismissRequest = { save() }, sheetState = sheet, containerColor = t.surface) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(title, { title = it }, Modifier.weight(1f), label = { Text("Item") }, singleLine = true, enabled = !planned)
                OutlinedTextField(quantity, { quantity = it }, Modifier.width(110.dp), label = { Text("Quantity") }, singleLine = true)
            }
            if (planned && !it.inCart) Text(
                "The planned meals need ${row.missing.orEmpty().ifEmpty { "some" }}. A quantity here is on top of that.",
                color = t.muted, fontSize = 12.sp,
            )
            OutlinedTextField(
                pack, { pack = it }, Modifier.fillMaxWidth(), label = { Text("Sold in packs of") }, singleLine = true,
                placeholder = { Text("e.g. 1 kg, or 6") },
            )
            OutlinedTextField(
                sizes, { sizes = it }, Modifier.fillMaxWidth(), label = { Text("Sizes") }, singleLine = true, isError = !readSizes.ok,
                placeholder = { Text("e.g. 1 = 125 g, 1 can = 400 g") },
                supportingText = if (readSizes.ok) null else ({ Text("Write it like: 1 can = 400 g, 1 = 100 g") }),
            )
            Text("Aisle", color = t.muted, fontSize = 12.sp)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(aisle.isBlank(), { aisle = "" }, { Text("Other") })
                aisles.forEach { a -> FilterChip(Shop.normalize(aisle) == Shop.normalize(a), { aisle = a }, { Text(a) }) }
            }
            OutlinedTextField(
                aisle, { aisle = it }, Modifier.fillMaxWidth(), label = { Text("Or type an aisle") }, singleLine = true,
                placeholder = { Text("e.g. Dairy") },
            )
            OutlinedTextField(note, { note = it }, Modifier.fillMaxWidth(), label = { Text("Note") }, placeholder = { Text("e.g. the lactose-free one") })
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedButton(onClick = { onClose(); onRemove(row) }) { Text(if (planned) "Have it" else "Remove") }
                if (!planned) TextButton(onClick = { onClose(); app.commit(listOf(it.copy(deleted = true)), "forgot ${it.title}") }) { Text("Forget", color = t.danger) }
                Spacer(Modifier.weight(1f))
                Button(onClick = { save() }) { Text("Save") }
            }
            Text(
                if (planned) "Have it: it's at home already, so it comes off the list."
                else "Remove takes it off the list; it's still suggested next time. Forget removes it for good.",
                color = t.muted, fontSize = 12.sp,
            )
            SeparateButtons(app, it.id, onClose)
        }
    }
}

/** What was merged into an item, each to be made an item of its own again. */
@Composable
fun SeparateButtons(app: AppState, id: String, onDone: () -> Unit) {
    Shop.mergedInto(app.repo.state.value.shopItems, id).forEach { x ->
        OutlinedButton(onClick = { onDone(); app.commit(listOf(Shop.separate(x)), "${x.title} is an item of its own again") }) { Text("Separate ${x.title}") }
    }
}

/**
 * Above the dock's field on Shop: what will be added ("🛒 Milk · 2 · Dairy") and things bought before
 * that match what's typed. Tap one to add it (with a typed quantity) and keep typing the next.
 */
@Composable
fun ShopSuggestions(app: AppState, haze: HazeState, text: String, onPicked: () -> Unit) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    if (text.isBlank()) return
    val p = Shop.parse(text)
    val sugg = remember(snap.shopItems, text) { Shop.suggest(snap.shopItems.values, text) }
    val line = Shop.describe(text, Shop.find(snap.shopItems, p.title))
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (sugg.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            sugg.forEach { s ->
                Row(
                    Modifier
                        .glass(haze, 18.dp)
                        .clickable {
                            app.addShop(listOfNotNull(p.quantity, s.title).joinToString(" "))
                            app.quickAddPrefill = "" // clears the field, keyboard stays
                            onPicked()
                        }
                        .padding(horizontal = 14.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(s.title, color = t.text, fontSize = 14.sp, fontWeight = FontWeight.Medium)
                    val extra = listOf(s.quantity, s.aisle).filter { it.isNotEmpty() }.joinToString(" · ")
                    if (extra.isNotEmpty()) Text("  $extra", color = t.muted, fontSize = 12.sp)
                }
            }
        }
        if (line.isNotEmpty()) Text(
            line, color = t.text, fontSize = 13.sp, maxLines = 1,
            modifier = Modifier.glass(haze, 14.dp).padding(horizontal = 14.dp, vertical = 8.dp),
        )
    }
}

/** Today's line under the habits: how much is on the list, tap → the list. */
@Composable
fun ShopLine(app: AppState) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    val n = remember(snap.shopItems, snap.meals, snap.recipes, app.today) { Shop.view(snap.shopItems.values, snap.needs(app.today)).toBuy }
    if (n == 0) return
    Text(
        "🛒 $n to buy →", color = t.muted, fontSize = 14.sp,
        modifier = Modifier.fillMaxWidth().clickable { app.openMeals(MealsTab.SHOPPING) }.padding(horizontal = 16.dp, vertical = 10.dp),
    )
}
