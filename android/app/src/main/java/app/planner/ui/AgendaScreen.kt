package app.planner.ui

import androidx.compose.foundation.background
import app.planner.core.Search
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.layout.positionInParent
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.ui.res.painterResource
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import app.planner.R
import app.planner.core.Agenda
import app.planner.core.Dates
import app.planner.core.Habits
import app.planner.core.HabitLog
import app.planner.core.Instance
import app.planner.core.Patch
import app.planner.core.habitLogId
import java.time.LocalTime
import java.time.format.TextStyle
import java.util.Locale
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun rememberNowMinute(app: AppState): Int {
    var now by remember { mutableIntStateOf(LocalTime.now().let { it.hour * 60 + it.minute }) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(30_000)
            now = LocalTime.now().let { it.hour * 60 + it.minute }
            app.refreshToday()
        }
    }
    return now
}

/** "Mon 14 Dec": the Today title's date. */
fun shortDate(date: String): String {
    val d = Dates.parse(date)
    return d.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.getDefault()) + " " + d.dayOfMonth + " " +
        d.month.getDisplayName(TextStyle.SHORT, Locale.getDefault())
}

fun dayLabel(date: String, today: String): String {
    val d = Dates.parse(date)
    val rel = when (Dates.diffDays(date, today)) {
        0L -> "Today · "
        1L -> "Tomorrow · "
        -1L -> "Yesterday · "
        else -> ""
    }
    return rel + d.dayOfWeek.getDisplayName(TextStyle.FULL, Locale.getDefault()) + " " + d.dayOfMonth + " " +
        d.month.getDisplayName(TextStyle.SHORT, Locale.getDefault())
}

/** One day: overdue/carried (today only), day tasks, hour grid. */
@Composable
fun AgendaDay(app: AppState, date: String) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    val nowMinute = rememberNowMinute(app)
    val day = remember(snap.agenda, snap.occurrences, date, app.today) {
        Agenda.dayView(date, app.today, snap.agenda.values, Agenda.indexOccurrences(snap.occurrences.values))
    }
    val haptic = LocalHapticFeedback.current
    val density = LocalDensity.current
    val hourPx = with(density) { HOUR.toPx() }
    val (h0, _) = gridRange(day.timed, snap.dayStartHour, snap.dayEndHour)

    // day-task drag (long-press): reorder, or drop on the grid to give it a time
    val rowTops = remember { mutableStateMapOf<String, Float>() }
    var gridTop by remember { mutableFloatStateOf(0f) }
    var dragKey by remember { mutableStateOf<String?>(null) }
    var dy by remember { mutableFloatStateOf(0f) }
    var lastSlot by remember { mutableStateOf<Any?>(null) }
    val rowH = with(density) { 48.dp.toPx() }
    val gridPad = with(density) { 8.dp.toPx() }

    // jump from search: scroll the highlighted entry into view
    val scroll = rememberScrollState()
    val rowY = remember { mutableStateMapOf<String, Float>() }
    var gridY by remember { mutableStateOf<Float?>(null) }
    val track = { key: String -> Modifier.onGloballyPositioned { rowY[key] = it.positionInParent().y } }
    LaunchedEffect(app.highlight, gridY, day) {
        val key = app.highlight ?: return@LaunchedEffect
        val timed = day.timed.find { it.key == key }
        val y = if (timed != null) gridY?.let { it + gridPad + (Dates.toMinutes(timed.start!!) - h0 * 60) / 60f * hourPx } else rowY[key]
        if (y != null) scroll.animateScrollTo((y - hourPx * 2).roundToInt().coerceAtLeast(0))
    }

    // the visible part of the scroll, for autoscroll while dragging (the dock covers the bottom)
    var viewTop by remember { mutableFloatStateOf(0f) }
    var viewBottom by remember { mutableFloatStateOf(0f) }
    val dockPx = with(density) { LocalDockInset.current.toPx() }
    val viewport = { if (viewBottom > viewTop) viewTop to viewBottom else null }

    // opening a day with no tasks: today at the current hour (a third of the way down), other days at
    // their first entry. With tasks it opens at the top, so they're the first thing seen.
    var opened by remember { mutableStateOf(false) }
    LaunchedEffect(gridY) {
        val gy = gridY ?: return@LaunchedEffect
        if (opened || app.highlight != null) return@LaunchedEffect
        opened = true
        if (day.dayTasks.isNotEmpty() || day.carried.isNotEmpty() || day.overdue.isNotEmpty()) return@LaunchedEffect
        val minute = if (date == app.today) nowMinute else day.timed.firstOrNull()?.start?.let { Dates.toMinutes(it) - 60 } ?: return@LaunchedEffect
        val lead = if (date == app.today) (viewBottom - viewTop).coerceAtLeast(0f) / 3 else 0f
        scroll.scrollTo((gy + gridPad + (minute - h0 * 60) / 60f * hourPx - lead).roundToInt().coerceAtLeast(0))
    }
    // a day task dragged near the top or bottom scrolls the day; dy then includes the scroll
    val taskEdge = rememberEdgeScroll(scroll, viewport)

    fun dropTarget(inst: Instance): Any? {
        val center = (rowTops[inst.key] ?: return null) + rowH / 2 + dy
        if (center > gridTop) {
            val m = h0 * 60 + ((center - gridTop - gridPad) / hourPx * 60 / 15).roundToInt() * 15
            return m.coerceIn(0, 23 * 60)
        }
        val others = day.dayTasks.filter { it.key != inst.key }
        return others.count { (rowTops[it.key] ?: 0f) + rowH / 2 < center }
    }

    /** the time a dragged day task would get, while it's over the grid */
    fun dropTime(inst: Instance): Int? =
        (dropTarget(inst) as? Int)?.takeIf { (rowTops[inst.key] ?: 0f) + rowH / 2 + dy > gridTop }

    fun drop(inst: Instance) {
        when (val tg = dropTarget(inst)) {
            is Int -> if (dropTime(inst) != null) {
                app.editInst(inst, Patch(time = Dates.fromMinutes(tg) to Dates.fromMinutes(minOf(tg + 60, 24 * 60 - 1))), "scheduled")
            } else if (inst in day.dayTasks) {
                val from = day.dayTasks.indexOf(inst)
                if (tg != from) {
                    val key = reorderedKey(day.dayTasks, from, tg)
                    // order is per series for repeating tasks
                    app.repo.state.value.agenda[inst.item.id]?.let { app.commit(listOf(it.copy(sortKey = key)), "reordered") }
                }
            }
        }
    }

    Column(
        Modifier.fillMaxSize()
            .onGloballyPositioned { viewTop = it.positionInRoot().y; viewBottom = viewTop + it.size.height - dockPx }
            .verticalScroll(scroll, enabled = dragKey == null),
    ) {
        if (date == app.today && day.overdue.isNotEmpty()) {
            SectionTitle("Overdue", danger = true)
            day.overdue.forEach { InstanceRow(app, it, "overdue", track(it.key)) }
        }
        if (date == app.today && day.carried.isNotEmpty()) {
            SectionTitle("Carried over")
            day.carried.forEach { InstanceRow(app, it, "carried", track(it.key)) }
        }
        SectionTitle("Tasks")
        if (day.dayTasks.isEmpty()) Text(
            "Nothing yet — tap to add", color = t.muted, fontSize = 13.sp,
            modifier = Modifier.fillMaxWidth().clickable { app.quickAddPrefill = "" }.padding(start = 16.dp, top = 6.dp, bottom = 10.dp),
        )
        day.dayTasks.forEach { inst ->
            val dragging = dragKey == inst.key
            Box(
                track(inst.key)
                    .zIndex(if (dragging) 5f else 0f)
                    .onGloballyPositioned { if (dragKey == null) rowTops[inst.key] = it.positionInRoot().y }
                    .graphicsLayer { if (dragging) { translationY = dy; shadowElevation = 16f } }
                    .background(if (dragging) t.raised else t.bg)
                    .pointerInput(inst.key, day) {
                        detectDragGesturesAfterLongPress(
                            onDragStart = { o ->
                                dragKey = inst.key; dy = 0f; lastSlot = null
                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                taskEdge.start((rowTops[inst.key] ?: 0f) + o.y) { d ->
                                    dy = d
                                    val s = dropTarget(inst)
                                    if (s != lastSlot) { lastSlot = s; haptic.performHapticFeedback(HapticFeedbackType.SegmentFrequentTick) }
                                }
                            },
                            onDrag = { ch, a -> ch.consume(); taskEdge.move(a.y) },
                            onDragEnd = { taskEdge.end(); drop(inst); dragKey = null; dy = 0f },
                            onDragCancel = { taskEdge.end(); dragKey = null; dy = 0f },
                        )
                    },
            ) {
                InstanceRow(app, inst, "day")
                // the time it would get, on the row itself: a line above the grid would push the grid down mid-drag
                if (dragging) dropTime(inst)?.let { m ->
                    Text(
                        "→ ${Dates.fromMinutes(m)}", color = t.accent, fontFamily = Mono,
                        modifier = Modifier.align(Alignment.CenterEnd).background(t.raised).padding(horizontal = 12.dp),
                    )
                }
            }
        }
        SectionTitle("Schedule")
        Box(Modifier.onGloballyPositioned { gridY = it.positionInParent().y; if (dragKey == null) gridTop = it.positionInRoot().y }) {
            HourGrid(
                app, day, date, nowMinute,
                onDropToTasks = { inst -> app.editInst(inst, Patch(time = null to null), "made a day task") },
                onTapSlot = { app.startEntryAt(date, it) },
                onDrawSlot = { from, to -> app.startEntryAt(date, from, to) },
                scroll = scroll,
                viewport = viewport,
            )
        }
        Spacer(Modifier.height(24.dp + LocalDockInset.current))
    }
}

@Composable
fun AgendaScreen(app: AppState) {
    if (app.searching) {
        AgendaSearch(app)
        return
    }
    val t = LocalTokens.current
    val base = remember { app.today }
    val center = 10_000
    val pager = rememberPagerState(initialPage = center + Dates.diffDays(app.agendaDate, base).toInt()) { 20_000 }
    val scope = rememberCoroutineScope()
    LaunchedEffect(pager) {
        snapshotFlow { pager.currentPage }.collect { app.agendaDate = Dates.addDays(base, (it - center).toLong()) }
    }
    LaunchedEffect(app.agendaDate) {
        val want = center + Dates.diffDays(app.agendaDate, base).toInt()
        if (want != pager.currentPage) pager.scrollToPage(want)
    }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { scope.launch { pager.animateScrollToPage(pager.currentPage - 1) } }) {
                Icon(painterResource(R.drawable.ic_chevron_left), "Previous day", tint = t.muted)
            }
            Text(dayLabel(app.agendaDate, app.today), Modifier.weight(1f), fontWeight = FontWeight.Medium, color = t.text)
            if (app.agendaDate != app.today) TextButton(onClick = { app.agendaDate = app.today }) { Text("Today", color = t.text) }
            IconButton(onClick = { scope.launch { pager.animateScrollToPage(pager.currentPage + 1) } }) {
                Icon(painterResource(R.drawable.ic_chevron_right), "Next day", tint = t.muted)
            }
        }
        WeekStrip(app)
        HorizontalPager(state = pager, modifier = Modifier.weight(1f), beyondViewportPageCount = 1) { page ->
            AgendaDay(app, Dates.addDays(base, (page - center).toLong()))
        }
    }
}

/** Mon–Sun strip with dots for days that have something. */
@Composable
private fun WeekStrip(app: AppState) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    val week = Dates.startOfWeek(app.agendaDate)
    val days = (0L until 7L).map { Dates.addDays(week, it) }
    val busy = remember(snap.agenda, snap.occurrences, week) {
        Agenda.instancesBetween(snap.agenda.values, Agenda.indexOccurrences(snap.occurrences.values), days.first(), days.last())
            .filter { !it.cancelled }.groupingBy { it.date }.eachCount()
    }
    // the selected day sits in a glass pill that slides between days; drag along the strip to scrub
    LiquidSelector(
        count = 7,
        selected = days.indexOf(app.agendaDate),
        onSelect = { app.agendaDate = days[it] },
        onScrub = { app.agendaDate = days[it] },
        jump = week,
        accent = true,
        modifier = Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 8.dp),
    ) { i, active ->
        val d = days[i]
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(Dates.parse(d).dayOfWeek.getDisplayName(TextStyle.NARROW, Locale.getDefault()), fontSize = 11.sp, color = if (active) t.text else t.muted)
            Text("${Dates.parse(d).dayOfMonth}", fontWeight = if (d == app.today || active) FontWeight.Bold else FontWeight.Normal,
                color = if (d == app.today) t.accent else t.text)
            Text(if ((busy[d] ?: 0) > 0) "•" else " ", color = t.muted, fontSize = 10.sp)
        }
    }
}

fun toggleHabit(app: AppState, habitId: String, date: String) {
    val id = habitLogId(habitId, date)
    val cur = app.repo.state.value.habitLogs[id]
    val log = if (cur == null) HabitLog(id = id, habitId = habitId, date = date) else cur.copy(deleted = !cur.deleted)
    app.repo.commit(listOf(log), if (log.deleted) "unlogged" else "logged")
}

/** Agenda search: matching entries across all dates; tap opens that day with the entry highlighted. */
@Composable
private fun AgendaSearch(app: AppState) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    val result = remember(snap.agenda, snap.occurrences, app.query, app.today) {
        Search.agenda(snap.agenda.values, Agenda.indexOccurrences(snap.occurrences.values), app.query, app.today)
    }
    if (app.query.isBlank()) {
        Text("Type to search titles and notes", color = t.muted, fontSize = 12.sp, modifier = Modifier.padding(16.dp))
        return
    }
    if (result.hits.isEmpty()) {
        Text("No matches", color = t.muted, modifier = Modifier.padding(16.dp))
        return
    }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = LocalDockInset.current)) {
        result.hits.forEachIndexed { i, hit ->
            val inst = hit.instance
            val past = inst.date < app.today
            if (i == 0 || past != (result.hits[i - 1].instance.date < app.today)) {
                item(key = "section-$past") { SectionTitle(if (past) "Past" else "Upcoming") }
            }
            item(key = inst.key + "@" + inst.date) {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .clickable {
                            app.closeSearch()
                            app.agendaDate = inst.date
                            app.highlight = inst.key
                        }
                        .padding(horizontal = 16.dp, vertical = 10.dp),
                ) {
                    val d = Dates.parse(inst.date)
                    Text(
                        d.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.getDefault()) + " " + d.dayOfMonth + " " +
                            d.month.getDisplayName(TextStyle.SHORT, Locale.getDefault()) +
                            (if (d.year != Dates.parse(app.today).year) " " + d.year else "") +
                            (inst.start?.let { " · $it" } ?: ""),
                        color = if (past) t.muted else t.accent, fontSize = 12.sp, fontFamily = Mono,
                    )
                    Text(
                        inst.title + if (hit.repeating) "  ↻" else "",
                        color = if (inst.done || past) t.muted else t.text,
                        textDecoration = if (inst.done) TextDecoration.LineThrough else null,
                        maxLines = 2, overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
        if (result.total > result.hits.size) item(key = "more") {
            Text("+${result.total - result.hits.size} more — keep typing", color = t.muted, fontSize = 12.sp, modifier = Modifier.padding(16.dp))
        }
    }
}
