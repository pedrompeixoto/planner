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
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
    val dates = remember(snap.habitLogs) {
        snap.habitLogs.values.filter { !it.deleted }.groupBy({ it.habitId }, { it.date }).mapValues { it.value.toSet() }
    }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = { week = Dates.addDays(week, -7) }) { Text("‹", fontSize = 20.sp) }
            Text(
                "Week of " + Dates.parse(week).let { "${it.dayOfMonth} ${it.month.getDisplayName(TextStyle.SHORT, Locale.getDefault())}" },
                Modifier.weight(1f), fontWeight = FontWeight.Medium,
            )
            if (week != Dates.startOfWeek(app.today)) TextButton(onClick = { week = Dates.startOfWeek(app.today) }) { Text("This week") }
            TextButton(onClick = { week = Dates.addDays(week, 7) }) { Text("›", fontSize = 20.sp) }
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
                        Text(dots(n, h.target) + if (h.period == "month") " /mo" else "", color = if (n >= h.target) t.accent else t.muted, fontSize = 12.sp)
                        if (streak > 0) Text("  ↑$streak", color = t.muted, fontSize = 12.sp, fontFamily = Mono)
                    }
                    // … the week's cells edge to edge below
                    Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
                        days.forEach { d ->
                            val on = d in ds
                            Box(
                                Modifier.weight(1f).height(44.dp).clickable(enabled = d <= app.today) { toggleHabit(app, h.id, d) },
                                contentAlignment = Alignment.Center,
                            ) {
                                Box(
                                    Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 4.dp)
                                        .height(32.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(if (on) t.accent else t.surface)
                                        .border(1.dp, if (d == app.today) t.accent else t.border, RoundedCornerShape(8.dp)),
                                )
                            }
                        }
                    }
                }
            }
            item(key = "archived-toggle") {
                TextButton(onClick = { showArchived = !showArchived }, modifier = Modifier.padding(start = 8.dp)) {
                    Text(if (showArchived) "Show active" else "Show archived", fontSize = 12.sp)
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
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    fun save(extra: (Habit) -> Habit = { it }) {
        onClose()
        val next = extra(h.copy(title = title.trim().ifEmpty { h.title }, target = target.toIntOrNull()?.coerceIn(1, 31) ?: h.target, period = period))
        if (next != h) app.repo.commit(listOf(next), "saved")
    }
    ModalBottomSheet(onDismissRequest = { save() }, sheetState = sheet, containerColor = t.surface) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedTextField(title, { title = it }, Modifier.fillMaxWidth(), label = { Text("Habit") }, singleLine = true)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(target, { target = it.filter(Char::isDigit) }, Modifier.width(100.dp), label = { Text("Target") }, singleLine = true)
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
