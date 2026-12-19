package app.planner.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.SheetValue
import androidx.compose.material3.rememberBottomSheetState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.planner.core.Dates
import app.planner.core.QuickAdd
import app.planner.core.Reminder
import app.planner.core.Repeat
import app.planner.core.uuidv7
import app.planner.core.Patch
import java.time.LocalDate
import java.time.ZoneOffset

/** How the sheet shows a repeat: one of the chips, or "custom" for what they can't express. */
private enum class RepeatMode { NONE, DAILY, WEEKDAYS, WEEKLY, CUSTOM }

private val DAY_KEYS = listOf("", "mon", "tue", "wed", "thu", "fri", "sat", "sun")
private val DAY_LETTERS = listOf("", "M", "T", "W", "T", "F", "S", "S")

private fun modeOf(r: Repeat?): RepeatMode = when {
    r == null -> RepeatMode.NONE
    r.until != null || r.count != null || r.interval != 1 -> RepeatMode.CUSTOM
    r.freq == "daily" -> RepeatMode.DAILY
    r.freq == "weekly" && r.weekdays == listOf(1, 2, 3, 4, 5) -> RepeatMode.WEEKDAYS
    r.freq == "weekly" -> RepeatMode.WEEKLY
    else -> RepeatMode.CUSTOM
}

/** Reminder presets for timed entries: quick-add spec → chip label. */
private val REMINDER_PRESETS = listOf("" to "None", "0" to "At start", "-5" to "5 min", "-15" to "15 min", "-60" to "1 h")

/**
 * Edit sheet for an agenda entry: pickers and chips instead of typed codes (the quick-add codes still
 * work in the add field). Saves on Save or on dismiss.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun AgendaEditSheet(app: AppState, key: String) {
    val inst = remember(key) { findInstance(app, key) } ?: run { app.editing = null; return }
    val t = LocalTokens.current
    val reminder = remember(key) { app.repo.state.value.reminders.values.firstOrNull { !it.deleted && it.itemId == inst.item.id } }
    val remOrig = reminder?.let { QuickAdd.formatReminder(it.offsetMinutes, it.atTime) } ?: ""
    val repOrig = inst.item.repeat?.let(QuickAdd::formatRepeat) ?: ""

    var title by remember { mutableStateOf(inst.title) }
    var date by remember { mutableStateOf(inst.date) }
    var allDay by remember { mutableStateOf(inst.start == null) }
    var start by remember { mutableStateOf(inst.start ?: "09:00") }
    var end by remember { mutableStateOf(inst.end ?: inst.start?.let { Dates.fromMinutes(minOf(Dates.toMinutes(it) + 60, 23 * 60 + 59)) } ?: "10:00") }
    var notes by remember { mutableStateOf(inst.notes) }
    var rollover by remember { mutableStateOf(inst.item.rollover) }
    var rem by remember { mutableStateOf(remOrig) }
    var mode by remember { mutableStateOf(modeOf(inst.item.repeat)) }
    var days by remember { mutableStateOf(inst.item.repeat?.weekdays?.toSet()?.ifEmpty { null } ?: setOf(Dates.parse(inst.date).dayOfWeek.value)) }
    var picking by remember { mutableStateOf<String?>(null) } // "date" | "start" | "end" | "reminder"
    val sheet = rememberBottomSheetState(SheetValue.Hidden, enabledValues = setOf(SheetValue.Hidden, SheetValue.Expanded))

    /** the repeat as the quick-add spec save() understands */
    fun repeatSpec(): String = when (mode) {
        RepeatMode.NONE -> ""
        RepeatMode.DAILY -> "daily"
        RepeatMode.WEEKDAYS -> "weekdays"
        RepeatMode.WEEKLY -> if (days == setOf(1, 2, 3, 4, 5)) "weekdays" else days.sorted().joinToString(",") { DAY_KEYS[it] }
        RepeatMode.CUSTOM -> repOrig
    }

    fun save() {
        app.editing = null
        var p = Patch()
        if (title.isNotBlank() && title.trim() != inst.title) p = p.copy(title = title.trim())
        if (notes != inst.notes) p = p.copy(notes = notes)
        if (date != inst.date) p = p.copy(date = date)
        val newTime = if (allDay) null to null else start to end
        if (newTime != (inst.start to inst.end)) p = p.copy(time = newTime)
        if (p != Patch()) app.editInst(inst, p, "saved")
        val series = app.repo.state.value.agenda[inst.item.id]
        if (series != null && rollover != series.rollover) app.repo.commit(listOf(series.copy(rollover = rollover)), "rollover")
        if (rem != remOrig) {
            if (rem.isEmpty()) reminder?.let { app.repo.commit(listOf(it.copy(deleted = true)), "reminder") }
            else QuickAdd.parseReminder(rem)?.let { spec ->
                app.repo.commit(listOf(reminder?.copy(offsetMinutes = spec.offsetMinutes, atTime = spec.atTime)
                    ?: Reminder(id = uuidv7(), itemId = inst.item.id, offsetMinutes = spec.offsetMinutes, atTime = spec.atTime)), "reminder")
            }
        }
        val rp = repeatSpec()
        if (rp != repOrig) {
            val cur = app.repo.state.value.agenda[inst.item.id]
            if (cur != null) {
                if (rp.isEmpty()) app.repo.commit(
                    listOf(cur.copy(repeat = null, date = inst.date)) + app.repo.ops.occurrencesOf(cur.id).map { it.copy(deleted = true) }, "repeat off",
                ) else {
                    val from = if (cur.repeat != null) cur.date else inst.date
                    QuickAdd.parseRepeat(rp, from)?.let { app.repo.commit(listOf(cur.copy(date = from, repeat = it)), "repeat") }
                }
            }
        }
    }

    ModalBottomSheet(onDismissRequest = { save() }, sheetState = sheet, containerColor = t.surface) {
        Column(
            Modifier.padding(horizontal = 16.dp).padding(bottom = 24.dp).verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(if (inst.isOccurrence) "Repeating event" else if (inst.start != null) "Event" else "Day task", color = t.muted, fontSize = 12.sp)
            OutlinedTextField(title, { title = it }, Modifier.fillMaxWidth(), label = { Text("Title") }, singleLine = true)

            // when
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                AssistChip(onClick = { picking = "date" }, label = { Text(shortDate(date)) })
                FilterChip(date == app.today, { date = app.today }, { Text("Today") })
                FilterChip(date == Dates.addDays(app.today, 1), { date = Dates.addDays(app.today, 1) }, { Text("Tomorrow") })
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("All day", Modifier.weight(1f))
                Switch(allDay, { allDay = it })
            }
            if (!allDay) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AssistChip(onClick = { picking = "start" }, label = { Text(start, fontFamily = Mono) })
                Text("–", color = t.muted)
                AssistChip(onClick = { picking = "end" }, label = { Text(end, fontFamily = Mono) })
            } else Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Roll over if unfinished", Modifier.weight(1f))
                Switch(rollover, { rollover = it })
            }

            // reminder
            Text("Reminder", color = t.muted, fontSize = 12.sp)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                val presets = if (allDay) REMINDER_PRESETS.take(1) else REMINDER_PRESETS
                presets.forEach { (spec, label) -> FilterChip(rem == spec, { rem = spec }, { Text(label) }) }
                val custom = rem.isNotEmpty() && presets.none { it.first == rem }
                FilterChip(custom, { picking = "reminder" }, {
                    Text(if (!custom) "At a time…" else QuickAdd.parseReminder(rem)?.let { r ->
                        r.atTime?.let { "at $it" } ?: "${r.offsetMinutes} min before"
                    } ?: rem)
                })
            }

            // repeat
            Text("Repeat", color = t.muted, fontSize = 12.sp)
            if (mode == RepeatMode.CUSTOM) Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Custom: " + (inst.item.repeat?.let(QuickAdd::describeRepeat) ?: ""), Modifier.weight(1f))
                TextButton(onClick = { mode = RepeatMode.WEEKLY }) { Text("Change", color = t.text) }
            } else {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    listOf(RepeatMode.NONE to "Never", RepeatMode.DAILY to "Daily", RepeatMode.WEEKDAYS to "Weekdays", RepeatMode.WEEKLY to "Weekly")
                        .forEach { (m, label) -> FilterChip(mode == m, { mode = m }, { Text(label) }) }
                }
                if (mode == RepeatMode.WEEKLY) Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    (1..7).forEach { d ->
                        FilterChip(
                            d in days,
                            { days = if (d in days && days.size > 1) days - d else days + d },
                            { Text(DAY_LETTERS[d]) },
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }

            OutlinedTextField(notes, { notes = it }, Modifier.fillMaxWidth().heightIn(min = 100.dp), label = { Text("Notes") })
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { app.editing = null; app.deleteInst(inst) }) { Text("Delete", color = t.danger) }
                Spacer(Modifier.weight(1f))
                Button(onClick = { save() }) { Text("Save") }
            }
        }
    }

    when (picking) {
        "date" -> DateDialog(date, onDismiss = { picking = null }) { date = it; picking = null }
        "start", "end", "reminder" -> {
            val which = picking!!
            val initial = when (which) {
                "start" -> start
                "end" -> end
                else -> QuickAdd.parseReminder(rem)?.atTime ?: "09:00"
            }
            TimeDialog(initial, onDismiss = { picking = null }) { hhmm ->
                when (which) {
                    "start" -> {
                        // a new start keeps the length
                        val len = (Dates.toMinutes(end) - Dates.toMinutes(start)).coerceAtLeast(15)
                        start = hhmm
                        end = Dates.fromMinutes(minOf(Dates.toMinutes(hhmm) + len, 23 * 60 + 59))
                    }
                    "end" -> end = if (Dates.toMinutes(hhmm) > Dates.toMinutes(start)) hhmm else Dates.fromMinutes(minOf(Dates.toMinutes(start) + 15, 23 * 60 + 59))
                    else -> rem = hhmm
                }
                picking = null
            }
        }
    }
}

/** Material date picker in a dialog; takes and returns "YYYY-MM-DD". */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DateDialog(initial: String, onDismiss: () -> Unit, onPick: (String) -> Unit) {
    val state = rememberDatePickerState(initialSelectedDateMillis = LocalDate.parse(initial).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli())
    DatePickerDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            TextButton(onClick = {
                state.selectedDateMillis?.let { onPick(java.time.Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate().toString()) } ?: onDismiss()
            }) { Text("OK") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    ) { DatePicker(state) }
}

/** 24 h time picker in a dialog; returns "HH:MM". */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TimeDialog(initial: String, onDismiss: () -> Unit, onPick: (String) -> Unit) {
    val m = Dates.toMinutes(initial)
    val state = rememberTimePickerState(initialHour = m / 60, initialMinute = m % 60, is24Hour = true)
    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = { TextButton(onClick = { onPick(Dates.fromMinutes(state.hour * 60 + state.minute)) }) { Text("OK") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
        text = { TimePicker(state) },
    )
}
