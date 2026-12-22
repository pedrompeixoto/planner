package app.planner.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.planner.core.Quantity
import app.planner.core.ShopItem
import app.planner.core.Tidy

/** A suggestion with what you change about it. */
private class Edited(val suggested: Tidy.Line, val first: Tidy.Preview?, val newPack: Boolean) {
    var on by mutableStateOf(true)
    var keep by mutableStateOf(suggested.ids[0])
    var text by mutableStateOf(first?.sizes ?: "")
    var pack by mutableStateOf(suggested.pack)
    val read get() = if (text == first?.sizes) Quantity.Read(true, suggested.sizes) else Quantity.parseSizes(text, suggested.sizes)
    fun line() = suggested.keeping(keep).copy(sizes = read.sizes, pack = pack.trim())
}

/**
 * What the AI suggests for the shopping list: things to merge, and sizes that make amounts add up. Nothing
 * changes until Apply; every line can be unticked or corrected first. Same as the web's ReviewPanel.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReviewSheet(app: AppState) {
    val t = LocalTokens.current
    val ai = app.shopAi
    val snap by app.repo.state.collectAsState()
    val rows = remember {
        ai.suggestions.map { l ->
            Edited(l, Tidy.preview(l, snap.shopItems, ai.needsOf), l.pack.isNotEmpty() && l.ids.none { !snap.shopItems[it]?.pack.isNullOrEmpty() })
        }
    }
    val previews = rows.map { r -> Tidy.preview(r.line(), snap.shopItems, ai.needsOf) }
    val ready = rows.filterIndexed { i, r -> r.on && previews[i] != null }
    val (merges, amounts) = rows.indices.partition { rows[it].suggested.ids.size > 1 }
    val sheet = rememberBottomSheetState(SheetValue.Hidden, enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded))
    ModalBottomSheet(onDismissRequest = { ai.drop() }, sheetState = sheet, containerColor = t.surface) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 24.dp)) {
            Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())) {
                if (merges.isNotEmpty()) Text("Merge", color = t.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                merges.forEach { ReviewLine(rows[it], previews[it], snap.shopItems) }
                if (amounts.isNotEmpty()) Text("Quantities", Modifier.padding(top = 4.dp), color = t.muted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                amounts.forEach { ReviewLine(rows[it], previews[it], snap.shopItems) }
                Text(
                    "Sizes are estimates. They're remembered for each item, and your recipes stay as they are.",
                    Modifier.padding(vertical = 8.dp), color = t.muted, fontSize = 12.sp,
                )
            }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = { ai.drop() }) { Text("Cancel", color = t.muted) }
                Spacer(Modifier.weight(1f))
                Button(onClick = { ai.apply(ready.map { it.line() }) }, enabled = ready.isNotEmpty() && ready.all { it.read.ok }) { Text("Apply ${ready.size}") }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ReviewLine(r: Edited, preview: Tidy.Preview?, items: Map<String, ShopItem>) {
    val t = LocalTokens.current
    val names = r.first?.before ?: r.suggested.ids.map { Tidy.Before(it, items[it]?.title ?: "", "") }
    val merge = names.size > 1
    val some = { s: String -> s.ifEmpty { "some" } }
    Row(Modifier.fillMaxWidth().clickable(enabled = preview != null) { r.on = !r.on }, verticalAlignment = Alignment.CenterVertically) {
        Checkbox(r.on && preview != null, { r.on = it }, enabled = preview != null)
        val bold = SpanStyle(fontWeight = FontWeight.SemiBold, color = t.text)
        Text(
            if (preview == null) buildAnnotatedString { append(names.joinToString(" + ") { it.title } + ": changed meanwhile") }
            else buildAnnotatedString {
                if (merge) {
                    withStyle(SpanStyle(color = t.text)) { append(names.joinToString(" + ") { "${it.title} (${some(it.amount)})" }) }
                    append(" → ")
                    withStyle(bold) { append(preview.title) }
                    append(" " + some(preview.after))
                } else {
                    withStyle(bold) { append(preview.title) }
                    append("  ${some(preview.before[0].amount)} → ${some(preview.after)}")
                }
            },
            color = t.muted, fontSize = 15.sp,
        )
    }
    if (r.on && preview != null) Column(Modifier.padding(start = 48.dp, bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (merge) {
            Text("Keep the name", color = t.muted, fontSize = 12.sp)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                names.forEach { n -> FilterChip(r.keep == n.id, { r.keep = n.id }, { Text(n.title) }) }
            }
        }
        if (!r.first?.sizes.isNullOrEmpty()) {
            val ok = r.read.ok
            OutlinedTextField(
                r.text, { r.text = it }, Modifier.fillMaxWidth(), label = { Text("Sizes") }, singleLine = true, isError = !ok,
                supportingText = if (ok) null else ({ Text("Write it like: 1 can = 400 g, 1 = 100 g") }),
            )
        }
        if (r.newPack) OutlinedTextField(r.pack, { r.pack = it }, Modifier.fillMaxWidth(), label = { Text("Sold in packs of") }, singleLine = true)
    }
    HorizontalDivider(color = t.border)
}
