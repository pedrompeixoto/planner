package app.planner.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.ui.res.painterResource
import app.planner.R
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.SheetValue
import androidx.compose.material3.rememberBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.planner.core.Dates
import app.planner.core.DeleteText
import app.planner.core.Habit
import app.planner.core.Habits
import app.planner.core.SortKey
import app.planner.core.uuidv7
import kotlinx.coroutines.launch
import java.time.format.TextStyle
import java.util.Locale

@Composable
fun HabitsScreen(app: AppState) {
    val t = LocalTokens.current
    val snap by app.repo.state.collectAsState()
    var week by remember { mutableStateOf(Dates.startOfWeek(app.today)) }
    var editing by remember { mutableStateOf<String?>(null) }
    var showArchived by remember { mutableStateOf(false) }
    val days = (0L until 7L).map { Dates.addDays(week, it) }
    val habits = snap.habits.values.filter { !it.deleted && it.archived == showArchived }.sortedBy { it.sortKey }
    val archivedCount = snap.habits.values.count { !it.deleted && it.archived }
    var menu by remember { mutableStateOf(false) }
    val dates = remember(snap.habitLogs) {
        snap.habitLogs.values.filter { !it.deleted }.groupBy({ it.habitId }, { it.date }).mapValues { it.value.toSet() }
    }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { week = Dates.addDays(week, -7) }) { Icon(painterResource(R.drawable.ic_chevron_left), "Previous week", tint = t.muted) }
            Text(
                "Week of " + Dates.parse(week).let { "${it.dayOfMonth} ${it.month.getDisplayName(TextStyle.SHORT, Locale.getDefault())}" },
                Modifier.weight(1f), fontWeight = FontWeight.Medium,
            )
            if (week != Dates.startOfWeek(app.today)) TextButton(onClick = { week = Dates.startOfWeek(app.today) }) { Text("This week", color = t.text) }
            IconButton(onClick = { week = Dates.addDays(week, 7) }) { Icon(painterResource(R.drawable.ic_chevron_right), "Next week", tint = t.muted) }
            if (archivedCount > 0 || showArchived) Box {
                IconButton(onClick = { menu = true }) { Icon(painterResource(R.drawable.ic_more), "More", tint = t.muted) }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = t.surface) {
                    DropdownMenuItem(
                        text = { Text(if (showArchived) "Show active" else "Show archived ($archivedCount)") },
                        onClick = { showArchived = !showArchived; menu = false },
                    )
                }
            }
        }
        // day letters over full-width columns, the same columns as each habit's cells
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp).padding(top = 4.dp)) {
            days.forEach { d ->
                Text(
                    Dates.parse(d).dayOfWeek.getDisplayName(TextStyle.NARROW, Locale.getDefault()) + " " + Dates.parse(d).dayOfMonth,
                    Modifier.weight(1f), fontSize = 11.sp, color = if (d == app.today) t.accent else t.muted,
                    textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                )
            }
        }
        if (habits.isEmpty()) Text(
            if (showArchived) "No archived habits." else "No habits yet. Add one below, e.g. \"Gym 3/w\".",
            color = t.muted, modifier = Modifier.padding(16.dp),
        )
        LazyColumn(Modifier.weight(1f), contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = LocalDockInset.current)) {
            items(habits, key = { it.id }) { h ->
                val ds = dates[h.id].orEmpty()
                val n = Habits.countInPeriod(h.period, ds, if (week <= app.today) minOf(Dates.addDays(week, 6), app.today) else week)
                val streak = Habits.streak(h, ds, app.today)
                Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
                    // name and progress on one line (tap to edit) …
                    Row(
                        Modifier.fillMaxWidth().clickable { editing = h.id }.padding(horizontal = 16.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(h.title, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        // up to 7 a dot each; more (monthly targets) as a count with a thin bar
                        if (h.target <= 7) Text(dots(n, h.target) + "  ", color = t.done, fontSize = 12.sp)
                        else Box(Modifier.padding(end = 8.dp).width(48.dp).height(4.dp).clip(RoundedCornerShape(2.dp)).background(t.border)) {
                            Box(Modifier.fillMaxWidth(minOf(1f, n / h.target.toFloat())).height(4.dp).background(t.done))
                        }
                        Text(
                            "$n/${h.target}" + if (h.period == "month") " this month" else "",
                            color = if (n >= h.target) t.done else t.muted, fontSize = 12.sp, fontFamily = Mono,
                        )
                        if (streak > 1) Text("  ↑$streak", color = t.muted, fontSize = 12.sp, fontFamily = Mono)
                        Icon(painterResource(R.drawable.ic_chevron_right), "Edit", tint = t.muted, modifier = Modifier.padding(start = 4.dp).size(16.dp))
                    }
                    // … the week's cells edge to edge below
                    Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
                        days.forEach { d ->
                            val on = d in ds
                            val future = d > app.today
                            Box(
                                Modifier.weight(1f).height(44.dp).clickable(enabled = d <= app.today) { toggleHabit(app, h.id, d) },
                                contentAlignment = Alignment.Center,
                            ) {
                                Box(
                                    Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 4.dp)
                                        .height(32.dp)
                                        .alpha(if (future) 0.5f else 1f)
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(if (on) t.done else t.surface)
                                        // missed days get a visible edge, days still to come none: they look different
                                        .border(
                                            1.dp,
                                            when { d == app.today -> t.accent; future -> androidx.compose.ui.graphics.Color.Transparent; else -> t.borderStrong },
                                            RoundedCornerShape(8.dp),
                                        ),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
    editing?.let { id -> snap.habits[id]?.let { HabitSheet(app, it) { editing = null } } }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HabitSheet(app: AppState, h: Habit, onClose: () -> Unit) {
    val t = LocalTokens.current
    var title by remember { mutableStateOf(h.title) }
    var target by remember { mutableStateOf(h.target.toString()) }
    var period by remember { mutableStateOf(h.period) }
    val sheet = rememberBottomSheetState(SheetValue.Hidden, enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded))
    fun save(extra: (Habit) -> Habit = { it }) {
        onClose()
        // an out-of-range target keeps the old one (the field says so while it's open)
        val next = extra(h.copy(title = title.trim().ifEmpty { h.title }, target = target.toIntOrNull()?.takeIf { it in 1..31 } ?: h.target, period = period))
        if (next != h) app.repo.commit(listOf(next), "saved")
    }
    ModalBottomSheet(onDismissRequest = { save() }, sheetState = sheet, containerColor = t.surface) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedTextField(title, { title = it }, Modifier.fillMaxWidth(), label = { Text("Habit") }, singleLine = true)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val targetBad = target.toIntOrNull()?.let { it !in 1..31 } ?: true
                OutlinedTextField(
                    target, { target = it.filter(Char::isDigit).take(3) }, Modifier.width(110.dp), label = { Text("Target") }, singleLine = true,
                    isError = targetBad, supportingText = if (targetBad) ({ Text("1–31") }) else null,
                )
                Text("times per", color = t.muted)
                FilterChip(period == "week", { period = "week" }, { Text("week") })
                FilterChip(period == "month", { period = "month" }, { Text("month") })
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = {
                    onClose()
                    app.scope.launch {
                        val logs = app.repo.state.value.habitLogs.values.count { it.habitId == h.id && !it.deleted }
                        when (app.confirmDelete(DeleteText.habit(h.title, logs), alt = if (h.archived) null else "Archive instead")) {
                            AppState.Answer.CONFIRM -> app.commit(listOf(h.copy(deleted = true)), "deleted habit")
                            AppState.Answer.ALT -> app.commit(listOf(h.copy(archived = true)), "archived")
                            AppState.Answer.CANCEL -> {}
                        }
                    }
                }) { Text("Delete", color = t.danger) }
                OutlinedButton(onClick = { save { it.copy(archived = !h.archived) } }) { Text(if (h.archived) "Unarchive" else "Archive") }
                Spacer(Modifier.weight(1f))
                Button(onClick = { save() }) { Text("Save") }
            }
        }
    }
}
