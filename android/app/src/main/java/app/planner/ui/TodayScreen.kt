package app.planner.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import app.planner.core.Agenda
import app.planner.core.Dates
import app.planner.core.Habits
import app.planner.core.Instance
import app.planner.core.Today
import kotlin.math.roundToInt

/**
 * Today: "right now". What's on and next, habit check-ins, the day's tasks in one list, the rest of
 * the day as a list. The hour grid (and drawing entries) lives on Agenda. Same content as the web
 * (shared/src/today.ts, core/Today.kt).
 */
@Composable
fun TodayScreen(app: AppState) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    val nowMinute = rememberNowMinute(app)
    val day = remember(snap.agenda, snap.occurrences, app.today) {
        Agenda.dayView(app.today, app.today, snap.agenda.values, Agenda.indexOccurrences(snap.occurrences.values))
    }
    val m = remember(day, nowMinute) { Today.model(day, nowMinute) }
    var showDone by rememberSaveable { mutableStateOf(false) }
    var showEarlier by rememberSaveable { mutableStateOf(false) }
    val tasksTotal = m.tasks.size + m.doneTasks.size

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        if (tasksTotal > 0) Text(
            "${m.doneTasks.size} of $tasksTotal tasks done", color = t.muted, fontSize = 13.sp,
            modifier = Modifier.padding(start = 16.dp, bottom = 4.dp),
        )
        if (m.now.isNotEmpty() || m.next != null || m.earlier.isNotEmpty() || m.later.isNotEmpty()) NowCard(app, m, nowMinute)

        HabitStrip(app)
        TodayMeals(app)
        ShopLine(app)

        SectionTitle("Tasks")
        if (m.tasks.isEmpty()) Text(
            if (m.doneTasks.isEmpty()) "Nothing yet — tap to add" else "All done",
            color = t.muted, fontSize = 13.sp,
            modifier = Modifier.fillMaxWidth().clickable { app.quickAddPrefill = "" }.padding(start = 16.dp, top = 6.dp, bottom = 10.dp),
        )
        TaskList(app, m.tasks)
        if (m.doneTasks.isNotEmpty()) {
            FoldRow((if (showDone) "▾ " else "▸ ") + "${m.doneTasks.size} done") { showDone = !showDone }
            if (showDone) m.doneTasks.forEach { InstanceRow(app, it.inst, it.section.name.lowercase()) }
        }

        if (m.later.isNotEmpty() || m.earlier.isNotEmpty()) {
            SectionTitle("Later today")
            m.later.forEach { InstanceRow(app, it, "timed") }
            if (m.earlier.isNotEmpty()) {
                FoldRow((if (showEarlier) "▾ " else "▸ ") + "Earlier (${m.earlier.size})") { showEarlier = !showEarlier }
                if (showEarlier) m.earlier.forEach { InstanceRow(app, it, "timed") }
            }
        }

        TextButton(
            onClick = { app.agendaDate = app.today; app.screen = Screen.AGENDA },
            modifier = Modifier.padding(start = 4.dp, top = 12.dp),
        ) { Text("Open in Agenda →", color = t.muted) }
        Spacer(Modifier.height(24.dp + LocalDockInset.current))
    }
}

/** What's running now and what's next, with how long until it changes. */
@Composable
private fun NowCard(app: AppState, m: Today.Model, nowMinute: Int) {
    val t = LocalTokens.current
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 6.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(t.surface)
            .border(1.dp, t.border, RoundedCornerShape(14.dp))
            .padding(6.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        m.now.forEach { i -> NowLine(app, i, "NOW", "ends in " + Today.minutesLabel(Today.span(i).last + 1 - nowMinute), now = true) }
        m.next?.let { i -> NowLine(app, i, "NEXT", "in " + Today.minutesLabel(Today.span(i).first - nowMinute), now = false) }
        if (m.now.isEmpty() && m.next == null) Text(
            "Nothing else scheduled today", color = t.muted, fontSize = 14.sp, modifier = Modifier.padding(10.dp),
        )
    }
}

@Composable
private fun NowLine(app: AppState, i: Instance, label: String, whenText: String, now: Boolean) {
    val t = LocalTokens.current
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(if (now) t.accentSoft else androidx.compose.ui.graphics.Color.Transparent)
            .clickable { app.editing = i.key }
            .padding(horizontal = 10.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, Modifier.width(44.dp), color = if (now) t.accent else t.muted, fontSize = 10.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.8.sp)
        Column(Modifier.weight(1f)) {
            Text(i.title, maxLines = 1, overflow = TextOverflow.Ellipsis, fontSize = 15.sp)
            Text("${i.start}–${i.end ?: ""}", fontFamily = Mono, fontSize = 11.sp, color = t.muted)
        }
        Text(whenText, color = t.muted, fontSize = 12.sp)
    }
}

/** Open tasks; long-press drag reorders today's own tasks (overdue / carried stay where they are). */
@Composable
private fun TaskList(app: AppState, tasks: List<Today.Task>) {
    val t = LocalTokens.current
    val haptic = LocalHapticFeedback.current
    val rowH = with(LocalDensity.current) { 48.dp.toPx() }
    var dragKey by remember { mutableStateOf<String?>(null) }
    var dy by remember { mutableFloatStateOf(0f) }
    val own = tasks.filter { it.section == Today.Section.TASKS }.map { it.inst }
    tasks.forEach { x ->
        val inst = x.inst
        val dragging = dragKey == inst.key
        val reorderable = x.section == Today.Section.TASKS && own.size > 1
        Box(
            Modifier
                .zIndex(if (dragging) 5f else 0f)
                .graphicsLayer { if (dragging) { translationY = dy; shadowElevation = 16f } }
                .background(if (dragging) t.raised else t.bg)
                .then(if (!reorderable) Modifier else Modifier.pointerInput(inst.key, own) {
                    detectDragGesturesAfterLongPress(
                        onDragStart = { dragKey = inst.key; dy = 0f; haptic.performHapticFeedback(HapticFeedbackType.LongPress) },
                        onDrag = { ch, a -> ch.consume(); dy += a.y },
                        onDragEnd = {
                            val from = own.indexOf(inst)
                            val to = (from + (dy / rowH).roundToInt()).coerceIn(0, own.size - 1)
                            if (from >= 0 && to != from) {
                                val key = reorderedKey(own, from, to)
                                app.repo.state.value.agenda[inst.item.id]?.let { app.commit(listOf(it.copy(sortKey = key)), "reordered") }
                            }
                            dragKey = null; dy = 0f
                        },
                        onDragCancel = { dragKey = null; dy = 0f },
                    )
                }),
        ) { InstanceRow(app, inst, x.section.name.lowercase()) }
    }
}

@Composable
private fun FoldRow(text: String, onClick: () -> Unit) {
    val t = LocalTokens.current
    Text(
        text, color = t.muted, fontSize = 13.sp,
        modifier = Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp),
    )
}

/** Habits as check-in chips: tap logs today. Logged today: green check on a green tint. */
@Composable
fun HabitStrip(app: AppState) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    val habits = snap.habits.values.filter { !it.deleted && !it.archived }.sortedBy { it.sortKey }
    if (habits.isEmpty()) return
    val dates = remember(snap.habitLogs) {
        snap.habitLogs.values.filter { !it.deleted }.groupBy({ it.habitId }, { it.date }).mapValues { it.value.toSet() }
    }
    SectionTitle("Habits")
    LazyRow(Modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
        items(habits, key = { it.id }) { h ->
            val ds = dates[h.id].orEmpty()
            val n = Habits.countInPeriod(h.period, ds, app.today)
            val doneToday = app.today in ds
            val streak = Habits.streak(h, ds, app.today)
            Column(
                Modifier
                    .padding(end = 8.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(if (doneToday) t.doneSoft else t.surface)
                    .clickable { toggleHabit(app, h.id, app.today) }
                    .heightIn(min = 48.dp)
                    .padding(horizontal = 12.dp, vertical = 8.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (doneToday) Text("✓ ", color = t.done, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                    Text(h.title, fontSize = 14.sp, color = t.text)
                }
                Row {
                    Text(if (h.target > 7) "$n/${h.target}" else dots(n, h.target), color = t.done, fontSize = 11.sp)
                    if (streak > 1) Text("  ↑$streak", color = t.muted, fontSize = 11.sp, fontFamily = Mono)
                }
            }
        }
    }
}
