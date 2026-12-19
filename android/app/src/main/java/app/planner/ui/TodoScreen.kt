package app.planner.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.draw.rotate
import app.planner.R
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.SheetValue
import androidx.compose.material3.rememberBottomSheetState
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import app.planner.core.Dates
import app.planner.core.DeleteText
import app.planner.core.Search
import app.planner.core.Row as TreeRow
import app.planner.core.SortKey
import app.planner.core.Task
import app.planner.core.Tree
import app.planner.core.uuidv7
import java.time.ZoneId
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private val ROW = 48.dp
private val INDENT = 24.dp

private sealed interface Target {
    data class Onto(val row: Int) : Target
    data class Between(val slot: Int, val depth: Int) : Target
}

@Composable
fun TodoScreen(app: AppState) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    var folded by remember { mutableStateOf(app.repo.prefs.folded) }
    var showDone by remember { mutableStateOf(false) }
    val dayStart = remember(app.today) { Dates.parse(app.today).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli() }
    val tree = remember(snap.tasks, folded, showDone, dayStart) {
        Tree.build(snap.tasks.values, folded) { showDone || !it.done || (it.completedAt ?: 0) >= dayStart }
    }
    // search: the whole tree (nothing folded, completed included), filtered to matches + their parents
    val fullTree = remember(snap.tasks) { Tree.build(snap.tasks.values, emptySet()) { true } }
    val found = remember(fullTree, app.query, app.searching) { if (app.searching) Search.todo(fullTree, app.query) else null }
    val rows = found?.rows ?: tree.rows
    /** done before today: hidden unless "Show older completed" */
    val olderDone = remember(snap.tasks, dayStart) { snap.tasks.values.count { !it.deleted && it.done && (it.completedAt ?: 0) < dayStart } }
    /** todo id → where it's scheduled in the agenda (the earliest open entry linked to it) */
    val scheduled = remember(snap.agenda) {
        snap.agenda.values.filter { it.taskId != null && !it.deleted && !it.done && it.repeat == null }
            .groupBy { it.taskId!! }.mapValues { (_, xs) -> xs.minBy { it.date } }
    }
    var menu by remember { mutableStateOf(false) }
    val rowsNow by rememberUpdatedState(rows)
    var editing by remember { mutableStateOf<String?>(null) }
    var lastOpened by remember { mutableStateOf<String?>(null) }
    val density = LocalDensity.current
    val rowPx = with(density) { ROW.toPx() }
    val indentPx = with(density) { INDENT.toPx() }
    val haptic = LocalHapticFeedback.current
    val list = rememberLazyListState()

    // drag state
    var dragId by remember { mutableStateOf<String?>(null) }
    var dragIndex by remember { mutableStateOf(0) }
    var blockEnd by remember { mutableStateOf(0) }
    var dy by remember { mutableFloatStateOf(0f) }
    var dx by remember { mutableFloatStateOf(0f) }
    var startScroll by remember { mutableFloatStateOf(0f) }
    var target by remember { mutableStateOf<Target?>(null) }
    var autoScroll by remember { mutableFloatStateOf(0f) }

    fun scrollPx() = list.firstVisibleItemIndex * rowPx + list.firstVisibleItemScrollOffset

    fun compute(): Target? {
        val drag = rows.getOrNull(dragIndex) ?: return null
        val pos = dragIndex * rowPx + rowPx / 2 + dy + (scrollPx() - startScroll)
        val i = floor(pos / rowPx).toInt()
        val frac = pos / rowPx - i
        val overSelf = i in dragIndex until blockEnd
        if (!overSelf && i in rows.indices && frac > 0.3f && frac < 0.7f) return Target.Onto(i)
        var slot = (if (frac >= 0.5f) i + 1 else i).coerceIn(0, rows.size)
        if (overSelf || (slot > dragIndex && slot <= blockEnd)) slot = dragIndex
        val above = (slot - 1 downTo 0).firstOrNull { it < dragIndex || it >= blockEnd }?.let { rows[it] }
        val below = (slot until rows.size).firstOrNull { it < dragIndex || it >= blockEnd }?.let { rows[it] }
        val max = above?.let { it.depth + 1 } ?: 0
        val min = below?.let { minOf(it.depth, max) } ?: 0
        return Target.Between(slot, (drag.depth + (dx / indentPx).roundToInt()).coerceIn(min, max))
    }

    fun drop() {
        val tg = target ?: return
        val row = rows.getOrNull(dragIndex) ?: return
        val id = row.task.id
        val parentId: String?
        val sortKey: String
        when (tg) {
            is Target.Onto -> {
                val p = rows[tg.row].task
                if (p.id == id || tree.isAncestor(id, p.id)) return
                parentId = p.id
                sortKey = SortKey.safeBetween(tree.children[p.id].orEmpty().filter { it.id != id }.lastOrNull()?.sortKey, null)
            }
            is Target.Between -> {
                if (tg.slot == dragIndex && tg.depth == row.depth) return
                var parent: String? = null
                var prev: String? = null
                for (k in tg.slot - 1 downTo 0) {
                    if (k in dragIndex until blockEnd) continue
                    val r = rows[k]
                    if (r.depth == tg.depth && prev == null) prev = r.task.id
                    if (r.depth < tg.depth) { parent = r.task.id; break }
                }
                if (parent != null && (parent == id || tree.isAncestor(id, parent))) return
                val sib = tree.children[parent ?: ""].orEmpty().filter { it.id != id }
                val pi = if (prev != null) sib.indexOfFirst { it.id == prev } else -1
                parentId = parent
                sortKey = SortKey.safeBetween(sib.getOrNull(pi)?.sortKey, sib.getOrNull(pi + 1)?.sortKey)
            }
        }
        val cur = snap.tasks[id] ?: return
        app.commit(listOf(cur.copy(parentId = parentId, sortKey = sortKey)), "moved")
    }

    // auto-scroll while dragging near the top or bottom edge
    LaunchedEffect(dragId) {
        while (dragId != null) {
            if (autoScroll != 0f) {
                list.scrollBy(autoScroll)
                val nt = compute()
                if (nt != target) { target = nt; haptic.performHapticFeedback(HapticFeedbackType.SegmentFrequentTick) }
            }
            delay(16)
        }
    }

    fun toggle(task: Task) {
        val done = !task.done
        app.repo.commit(listOf(task.copy(done = done, completedAt = if (done) app.repo.now() else null)), if (done) "done" else "not done")
    }

    fun delete(task: Task) = app.scope.launch {
        val ids = tree.subtree(task.id)
        if (app.confirmDelete(DeleteText.task(task.title, ids.size)) != AppState.Answer.CONFIRM) return@launch
        app.commit(ids.mapNotNull { snap.tasks[it]?.copy(deleted = true) }, if (ids.size > 1) "deleted ${ids.size} tasks" else "deleted")
    }

    fun add(text: String, parentId: String?) {
        val kids = tree.children[parentId ?: ""].orEmpty()
        val now = app.repo.now()
        app.repo.commit(
            listOf(Task(id = uuidv7(), title = text, parentId = parentId, sortKey = SortKey.safeBetween(kids.lastOrNull()?.sortKey, null), createdAt = now)),
            "added",
        )
    }

    // closing the search: back to the full list, at the last task opened from the results
    LaunchedEffect(app.searching) {
        val id = lastOpened
        if (app.searching || id == null) return@LaunchedEffect
        lastOpened = null
        val anc = HashSet<String>()
        var p = tree.parentOf[id]
        while (!p.isNullOrEmpty()) { anc.add(p); p = tree.parentOf[p] }
        if (folded.any { it in anc }) { folded = folded - anc; app.repo.prefs.folded = folded }
        delay(50) // let the unfolded list compose
        val i = rowsNow.indexOfFirst { it.task.id == id }
        if (i >= 0) { list.scrollToItem(maxOf(0, i - 3)); app.highlight = id }
    }

    Column(Modifier.fillMaxSize()) {
        if (found != null) Text(
            if (app.query.isBlank()) "Type to search titles and notes" else "${found.matched.size} match" + (if (found.matched.size == 1) "" else "es"),
            color = t.muted, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
        ) else Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("${rows.count { !it.task.done }} open", color = t.muted, fontSize = 12.sp, modifier = Modifier.weight(1f))
            Box {
                IconButton(onClick = { menu = true }) { Icon(painterResource(R.drawable.ic_more), "More", tint = t.muted) }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = t.surface) {
                    if (olderDone > 0 || showDone) DropdownMenuItem(
                        text = { Text(if (showDone) "Hide older completed" else "Show older completed ($olderDone)") },
                        onClick = { showDone = !showDone; menu = false },
                    )
                    DropdownMenuItem(
                        text = { Text(if (folded.isEmpty()) "Fold all" else "Unfold all") },
                        onClick = {
                            folded = if (folded.isEmpty()) tree.children.keys.filter { it.isNotEmpty() }.toSet() else emptySet()
                            app.repo.prefs.folded = folded
                            menu = false
                        },
                    )
                }
            }
        }
        Box(
            Modifier.weight(1f).pointerInput(tree) {
                detectDragGesturesAfterLongPress(
                    onDragStart = { at ->
                        if (found != null) return@detectDragGesturesAfterLongPress // no drag while filtering
                        val i = floor((at.y + scrollPx()) / rowPx).toInt()
                        if (i !in rows.indices) return@detectDragGesturesAfterLongPress
                        var end = i + 1
                        while (end < rows.size && rows[end].depth > rows[i].depth) end++
                        dragIndex = i; blockEnd = end; dy = 0f; dx = 0f
                        startScroll = scrollPx()
                        dragId = rows[i].task.id
                        target = null
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                    },
                    onDrag = { ch, amount ->
                        if (dragId == null) return@detectDragGesturesAfterLongPress
                        ch.consume()
                        dy += amount.y; dx += amount.x
                        val h = list.layoutInfo.viewportSize.height
                        autoScroll = when {
                            ch.position.y < rowPx -> -12f
                            ch.position.y > h - rowPx -> 12f
                            else -> 0f
                        }
                        val nt = compute()
                        if (nt != target) { target = nt; haptic.performHapticFeedback(HapticFeedbackType.SegmentFrequentTick) }
                    },
                    onDragEnd = { if (dragId != null) drop(); dragId = null; target = null; autoScroll = 0f; dy = 0f },
                    onDragCancel = { dragId = null; target = null; autoScroll = 0f; dy = 0f },
                )
            },
        ) {
            LazyColumn(
                state = list, modifier = Modifier.fillMaxSize(), userScrollEnabled = dragId == null,
                contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = LocalDockInset.current),
            ) {
                itemsIndexed(rows, key = { _, r -> r.task.id }) { index, row ->
                    val inBlock = dragId != null && index in dragIndex until blockEnd
                    val rowState by rememberUpdatedState(row)
                    val swipe = rememberSwipeToDismissBoxState()
                    // a swipe acts but the row stays: act on where it settled, then spring it back.
                    // (Not in onDismiss: it reads the direction from the offset, which the reset is already moving.)
                    LaunchedEffect(swipe.settledValue) {
                        when (swipe.settledValue) {
                            SwipeToDismissBoxValue.EndToStart -> delete(rowState.task)
                            SwipeToDismissBoxValue.StartToEnd -> toggle(rowState.task)
                            SwipeToDismissBoxValue.Settled -> return@LaunchedEffect
                        }
                        swipe.reset()
                    }
                    SwipeToDismissBox(
                        state = swipe,
                        gesturesEnabled = dragId == null,
                        enableDismissFromStartToEnd = true,
                        onDismiss = {}, // handled above
                        backgroundContent = {
                            val toDone = swipe.dismissDirection == SwipeToDismissBoxValue.StartToEnd
                            Box(
                                Modifier.fillMaxSize().background(if (toDone) t.doneSoft else t.dangerSoft).padding(horizontal = 20.dp),
                                contentAlignment = if (toDone) Alignment.CenterStart else Alignment.CenterEnd,
                            ) { Text(if (toDone) "✓ done" else "delete", color = if (toDone) t.done else t.danger) }
                        },
                        modifier = Modifier
                            .zIndex(if (inBlock) 5f else 0f)
                            .graphicsLayer {
                                if (inBlock) {
                                    translationY = dy + (scrollPx() - startScroll)
                                    alpha = 0.92f
                                    shadowElevation = 12f
                                }
                            },
                    ) {
                        TodoRow(
                            row = row,
                            dragging = inBlock,
                            dim = found != null && row.task.id !in found.matched,
                            highlight = app.highlight == row.task.id,
                            scheduled = scheduled[row.task.id]?.let { scheduledLabel(it.date, it.rollover, app.today) },
                            onScheduled = {
                                scheduled[row.task.id]?.let { a -> app.agendaDate = maxOf(a.date, app.today); app.screen = Screen.AGENDA }
                            },
                            onTap = { editing = row.task.id; if (found != null) lastOpened = row.task.id },
                            onToggle = { toggle(row.task) },
                            onFold = {
                                folded = if (row.task.id in folded) folded - row.task.id else folded + row.task.id
                                app.repo.prefs.folded = folded
                            },
                        )
                    }
                }
            }
            // drop indicator
            val tg = target
            if (dragId != null && tg != null) {
                val scroll = scrollPx()
                when (tg) {
                    is Target.Onto -> Box(
                        Modifier
                            .offset { IntOffset((12.dp.toPx() + rows[tg.row].depth * indentPx).roundToInt(), (tg.row * rowPx - scroll).roundToInt()) }
                            .fillMaxWidth().height(ROW)
                            .border(1.5.dp, t.accent, RoundedCornerShape(6.dp)),
                    )
                    is Target.Between -> Box(
                        Modifier
                            .offset { IntOffset((12.dp.toPx() + tg.depth * indentPx).roundToInt(), (tg.slot * rowPx - scroll - 1).roundToInt()) }
                            .fillMaxWidth().height(2.dp).background(t.accent),
                    )
                }
            }
            if (rows.isEmpty() && found != null && app.query.isNotBlank()) Text("No matches", color = t.muted, modifier = Modifier.align(Alignment.Center))
            else if (rows.isEmpty() && found == null) Text("No tasks. Add one below.", color = t.muted, modifier = Modifier.align(Alignment.Center))
        }
    }

    editing?.let { id ->
        snap.tasks[id]?.let { task ->
            TaskSheet(app, task, tree, onClose = { editing = null }, onDelete = { editing = null; delete(task) }, onAddChild = { add(it, task.id) })
        } ?: run { editing = null }
    }
}

@Composable
private fun TodoRow(
    row: TreeRow,
    dragging: Boolean,
    dim: Boolean,
    highlight: Boolean,
    scheduled: Pair<String, Boolean>?,
    onScheduled: () -> Unit,
    onTap: () -> Unit,
    onToggle: () -> Unit,
    onFold: () -> Unit,
) {
    val t = LocalTokens.current
    Row(
        Modifier
            .fillMaxWidth()
            .height(ROW)
            .background(if (dragging) t.raised else if (highlight) t.accentSoft.compositeOver(t.bg) else t.bg) // opaque: the swipe layer sits below
            .clickable(onClick = onTap)
            .padding(start = 4.dp + INDENT * row.depth, end = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(32.dp).clickable(enabled = row.childCount > 0, onClick = onFold), contentAlignment = Alignment.Center) {
            if (row.childCount > 0) Icon(
                painterResource(R.drawable.ic_chevron_down), if (row.folded) "Unfold" else "Fold", tint = t.muted,
                modifier = Modifier.size(18.dp).rotate(if (row.folded) -90f else 0f),
            )
        }
        CheckBox(row.task.done, onToggle)
        Text(
            row.task.title,
            Modifier.weight(1f),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            color = if (row.task.done || dim) t.muted else t.text,
            textDecoration = if (row.task.done) TextDecoration.LineThrough else null,
        )
        scheduled?.let { (label, overdue) ->
            Text(
                label, fontSize = 11.sp, color = if (overdue) t.danger else t.muted,
                modifier = Modifier.padding(start = 6.dp).clip(RoundedCornerShape(50)).background(if (overdue) t.dangerSoft else t.raised)
                    .clickable(onClick = onScheduled).padding(horizontal = 8.dp, vertical = 2.dp),
            )
        }
        if (row.task.notes.isNotBlank()) Icon(painterResource(R.drawable.ic_notes), "Has notes", tint = t.muted, modifier = Modifier.padding(start = 6.dp).size(14.dp))
        if (row.childCount > 0) Text("  ${row.doneCount}/${row.childCount}", color = t.muted, fontSize = 12.sp, fontFamily = Mono)
    }
}

@OptIn(ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun TaskSheet(app: AppState, task: Task, tree: Tree, onClose: () -> Unit, onDelete: () -> Unit, onAddChild: (String) -> Unit) {
    val t = LocalTokens.current
    var title by remember(task.id) { mutableStateOf(task.title) }
    var notes by remember(task.id) { mutableStateOf(task.notes) }
    var child by remember(task.id) { mutableStateOf("") }
    var pickDate by remember(task.id) { mutableStateOf(false) }
    val sheet = rememberBottomSheetState(SheetValue.Hidden, enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded))
    fun save() {
        onClose()
        if (title.isNotBlank() && (title.trim() != task.title || notes != task.notes)) {
            app.repo.state.value.tasks[task.id]?.let { app.repo.commit(listOf(it.copy(title = title.trim(), notes = notes)), "saved") }
        }
    }
    fun schedule(date: String) {
        save()
        val s = app.repo.state.value
        val last = s.agenda.values.filter { !it.deleted && it.date == date && it.start == null }.maxOfOrNull { it.sortKey }
        app.repo.commit(listOf(newDayTask(date, task.title, SortKey.between(last, null), s.rolloverDefault).copy(taskId = task.id)), "scheduled")
        app.message("Scheduled for $date")
    }
    ModalBottomSheet(onDismissRequest = { save() }, sheetState = sheet, containerColor = t.surface) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedTextField(title, { title = it }, Modifier.fillMaxWidth(), label = { Text("Task") })
            OutlinedTextField(notes, { notes = it }, Modifier.fillMaxWidth().height(120.dp), label = { Text("Notes") })
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(child, { child = it }, Modifier.weight(1f), label = { Text("Add subtask") }, singleLine = true)
                Spacer(Modifier.width(8.dp))
                Button(onClick = { if (child.isNotBlank()) { onAddChild(child.trim()); child = "" } }) { Text("Add") }
            }
            val parent = tree.parentOf[task.id]
            androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { schedule(app.today) }) { Text("Do today") }
                OutlinedButton(onClick = { schedule(Dates.addDays(app.today, 1)) }) { Text("Tomorrow") }
                OutlinedButton(onClick = { pickDate = true }) { Text("Pick date…") }
                if (!parent.isNullOrEmpty()) OutlinedButton(onClick = {
                    tree.outdent(task.id)?.let { p -> app.repo.commit(listOf(task.copy(parentId = p.parentId, sortKey = p.sortKey)), "outdented") }
                    onClose()
                }) { Text("Outdent") }
            }
            Row {
                OutlinedButton(onClick = onDelete) { Text("Delete", color = t.danger) }
                Spacer(Modifier.weight(1f))
                Button(onClick = { save() }) { Text("Save") }
            }
        }
    }
    if (pickDate) DateDialog(app.today, onDismiss = { pickDate = false }) { pickDate = false; schedule(it) }
}

/** When a todo is scheduled in the agenda: "Today", "Tomorrow", "Tue 15", or "overdue" (label, overdue). */
fun scheduledLabel(date: String, rollover: Boolean, today: String): Pair<String, Boolean> = when {
    date < today -> if (rollover) "Today" to false else "overdue" to true
    date == today -> "Today" to false
    date == Dates.addDays(today, 1) -> "Tomorrow" to false
    else -> Dates.parse(date).let { it.dayOfWeek.getDisplayName(java.time.format.TextStyle.SHORT, java.util.Locale.getDefault()) + " " + it.dayOfMonth } to false
}
