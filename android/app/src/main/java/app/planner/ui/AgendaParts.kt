package app.planner.ui

import androidx.compose.foundation.background
import androidx.compose.ui.graphics.Color
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.withFrameNanos
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import app.planner.core.Agenda
import app.planner.core.AgendaItem
import app.planner.core.Dates
import app.planner.core.Instance
import app.planner.core.Patch
import app.planner.core.QuickAdd
import app.planner.core.Reminder
import app.planner.core.SortKey
import app.planner.core.uuidv7
import kotlin.math.roundToInt

val HOUR = 64.dp

data class Lane(val lane: Int, val of: Int)

/** Side-by-side lanes for overlapping entries (same as the web). */
fun lanes(timed: List<Instance>): Map<String, Lane> {
    data class It(val key: String, val s: Int, val e: Int)
    val items = timed.filter { it.start != null }.map {
        val s = Dates.toMinutes(it.start!!)
        It(it.key, s, maxOf(s + 15, it.end?.let(Dates::toMinutes) ?: (s + 60)))
    }.sortedWith(compareBy<It>({ it.s }, { -it.e }))
    val out = HashMap<String, Lane>()
    var cluster = ArrayList<Pair<String, Int>>()
    var clusterEnd = -1
    var laneEnds = ArrayList<Int>()
    fun flush() {
        cluster.forEach { (k, l) -> out[k] = Lane(l, laneEnds.size) }
        cluster = ArrayList(); laneEnds = ArrayList()
    }
    for (it in items) {
        if (it.s >= clusterEnd) flush()
        var lane = laneEnds.indexOfFirst { end -> end <= it.s }
        if (lane < 0) { laneEnds.add(0); lane = laneEnds.size - 1 }
        laneEnds[lane] = it.e
        cluster.add(it.key to lane)
        clusterEnd = maxOf(clusterEnd, it.e)
    }
    flush()
    return out
}

fun gridRange(timed: List<Instance>, startHour: Int, endHour: Int): Pair<Int, Int> {
    var s = startHour
    var e = endHour
    for (i in timed) {
        val st = i.start ?: continue
        s = minOf(s, Dates.toMinutes(st) / 60)
        e = maxOf(e, (Dates.toMinutes(i.end ?: st) + 59) / 60)
    }
    return maxOf(0, s) to minOf(24, maxOf(e, s + 1))
}

private fun snap(min: Float) = ((min / 15f).roundToInt() * 15)

/**
 * The hour grid for one day. Long-press a block to move it (15-min snap, haptic tick per
 * step); drag its bottom handle to resize; drag it up into the task list to make it a
 * day task. One write on drop.
 */
@Composable
fun HourGrid(
    app: AppState,
    day: Agenda.DayView,
    date: String,
    nowMinute: Int,
    onDropToTasks: (Instance) -> Unit,
    modifier: Modifier = Modifier,
    /** tap on empty grid: the half hour tapped, in minutes */
    onTapSlot: (Int) -> Unit = {},
    /** long press on empty grid, then drag: the box drawn, start to end minutes */
    onDrawSlot: (Int, Int) -> Unit = { _, _ -> },
    /** the scroll the grid sits in, and its visible top/bottom in root coordinates:
     *  drawing a box near either edge scrolls */
    scroll: ScrollState? = null,
    viewport: () -> Pair<Float, Float>? = { null },
) {
    val t = LocalTokens.current
    val s = app.repo.state.value
    val (h0, h1) = gridRange(day.timed, s.dayStartHour, s.dayEndHour)
    val density = LocalDensity.current
    val hourPx = with(density) { HOUR.toPx() }
    val haptic = LocalHapticFeedback.current
    val laneMap = remember(day.timed) { lanes(day.timed) }
    // long press + drag on empty grid draws a new entry's box
    var ghostAnchor by remember { mutableStateOf<Int?>(null) }
    var ghostFrom by remember { mutableIntStateOf(0) }
    var ghostTo by remember { mutableIntStateOf(0) }
    var ghostY by remember { mutableFloatStateOf(0f) }
    var ghostEndedAt by remember { mutableLongStateOf(0L) }
    var gridRootY by remember { mutableFloatStateOf(0f) }
    var fingerRootY by remember { mutableFloatStateOf(0f) }
    fun minuteAt(y: Float) = (h0 * 60 + (y / hourPx * 60f).roundToInt()).coerceIn(0, 24 * 60 - 1)
    /** the box from the anchor to the finger, 15 min steps; a tick per change */
    fun stretchTo(a: Int) {
        val m = (minuteAt(ghostY) + 7) / 15 * 15
        val (f, to) = if (m >= a) a to maxOf(m, a + 15) else m to a + 15
        if (f != ghostFrom || to != ghostTo) haptic.performHapticFeedback(HapticFeedbackType.SegmentFrequentTick)
        ghostFrom = f; ghostTo = to
    }
    // while drawing, a finger near the top or bottom edge scrolls, faster the closer it gets
    val drawing = ghostAnchor != null
    LaunchedEffect(drawing, scroll) {
        if (!drawing || scroll == null) return@LaunchedEffect
        val edge = with(density) { 72.dp.toPx() }
        val maxStep = with(density) { 8.dp.toPx() }
        // gentle near the edge's inner line, full speed at the very edge
        fun ramp(x: Float) = x.coerceIn(0f, 1f).let { it * it }
        while (true) {
            withFrameNanos { }
            val a = ghostAnchor ?: break
            val (top, bottom) = viewport() ?: continue
            val y = fingerRootY
            val step = when {
                y > bottom - edge -> maxStep * ramp((y - (bottom - edge)) / edge)
                y < top + edge -> -maxStep * ramp((top + edge - y) / edge)
                else -> 0f
            }
            if (step == 0f) continue
            val used = scroll.scrollBy(step)
            // the grid moved under a still finger
            if (used != 0f) { ghostY += used; stretchTo(a) }
        }
    }

    BoxWithConstraints(
        modifier.fillMaxWidth().height(HOUR * (h1 - h0)).padding(top = 8.dp)
            // blocks take their own taps first; this only sees taps on empty grid
            .pointerInput(h0, hourPx) {
                detectTapGestures { o ->
                    // the release that ends a drawn box is not a tap
                    if (ghostAnchor == null && System.currentTimeMillis() - ghostEndedAt > 300) {
                        onTapSlot(h0 * 60 + (o.y / hourPx * 60f).toInt().coerceAtLeast(0) / 30 * 30)
                    }
                }
            }
            .onGloballyPositioned { gridRootY = it.positionInRoot().y }
            .pointerInput(h0, hourPx) {
                detectDragGesturesAfterLongPress(
                    onDragStart = { o ->
                        val a = minuteAt(o.y) / 15 * 15
                        ghostAnchor = a; ghostY = o.y; fingerRootY = gridRootY + o.y; ghostFrom = a; ghostTo = a + 30
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                    },
                    onDrag = { change, _ ->
                        change.consume()
                        val a = ghostAnchor ?: return@detectDragGesturesAfterLongPress
                        // absolute position, not summed deltas: the grid may have scrolled in between
                        ghostY = change.position.y; fingerRootY = gridRootY + change.position.y
                        stretchTo(a)
                    },
                    onDragEnd = {
                        if (ghostAnchor != null) onDrawSlot(ghostFrom, ghostTo)
                        ghostAnchor = null; ghostEndedAt = System.currentTimeMillis()
                    },
                    onDragCancel = { ghostAnchor = null; ghostEndedAt = System.currentTimeMillis() },
                )
            },
    ) {
        val width = maxWidth
        // the box being drawn, or, once let go (or after a tap), the entry being typed
        val draft = app.draftSlot?.takeIf { it.date == date }
        val box = if (ghostAnchor != null) Triple(ghostFrom, ghostTo, "") else draft?.let { Triple(it.from, it.to, it.title) }
        if (box != null) {
            val (ghostFrom, ghostTo, title) = box
            Box(
                Modifier
                    .zIndex(4f)
                    .offset(x = 56.dp, y = HOUR * ((ghostFrom - h0 * 60) / 60f))
                    .width(width - 60.dp)
                    .height(HOUR * ((ghostTo - ghostFrom) / 60f) - 2.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .background(t.accentSoft)
                    .border(1.5.dp, t.accent, RoundedCornerShape(6.dp))
                    .padding(horizontal = 8.dp, vertical = 3.dp),
            ) {
                Column {
                    Text("${Dates.fromMinutes(ghostFrom)}–${Dates.fromMinutes(ghostTo)}", fontFamily = Mono, fontSize = 11.sp, color = t.accent)
                    if (title.isNotBlank() && ghostTo - ghostFrom >= 30) Text(title, fontSize = 13.sp, color = t.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        for (h in h0 until h1) {
            Box(Modifier.offset(y = HOUR * (h - h0)).fillMaxWidth().height(1.dp).background(t.border))
            Text(
                "%02d:00".format(h), fontFamily = Mono, fontSize = 11.sp, color = t.muted,
                modifier = Modifier.offset(x = 8.dp, y = HOUR * (h - h0) - 8.dp).background(t.bg).padding(end = 4.dp),
            )
        }
        if (date == app.today && nowMinute in h0 * 60 until h1 * 60) {
            val y = HOUR * ((nowMinute - h0 * 60) / 60f)
            Box(Modifier.offset(x = 52.dp, y = y - 1.dp).fillMaxWidth().height(2.dp).background(t.accent).zIndex(3f))
        }
        for (inst in day.timed) {
            val st = Dates.toMinutes(inst.start!!)
            val en = inst.end?.let(Dates::toMinutes) ?: (st + 60)
            val lane = laneMap[inst.key] ?: Lane(0, 1)
            var dy by remember(inst.key) { mutableFloatStateOf(0f) }
            var resizeDy by remember(inst.key) { mutableFloatStateOf(0f) }
            var dragging by remember(inst.key) { mutableStateOf(false) }
            var lastStep by remember(inst.key) { mutableIntStateOf(0) }
            // gesture callbacks outlive this composition: they read the latest values through these
            val cur by rememberUpdatedState(inst)
            val gridStart by rememberUpdatedState(h0)
            fun startOf(i: Instance) = Dates.toMinutes(i.start!!)
            fun lenOf(i: Instance) = (i.end?.let(Dates::toMinutes) ?: (startOf(i) + 60)) - startOf(i)
            fun movedStart(i: Instance) = (startOf(i) + snap(dy / hourPx * 60f)).coerceIn(0, 24 * 60 - lenOf(i) - 1)
            fun resizedEnd(i: Instance) = (startOf(i) + lenOf(i) + snap(resizeDy / hourPx * 60f)).coerceIn(startOf(i) + 15, 24 * 60 - 1)
            fun isAbove(i: Instance) = (startOf(i) - gridStart * 60) / 60f * hourPx + dy < -hourPx / 2
            val newStart = movedStart(inst)
            val newEnd = if (resizeDy != 0f) resizedEnd(inst) else newStart + (en - st)
            val aboveGrid = dragging && isAbove(inst)
            val laneW = (width - 60.dp) / lane.of
            val isNow = date == app.today && nowMinute in st until en
            val blockH = maxOf(22.dp, HOUR * ((en - st) / 60f) - 2.dp)
            val shortBlock = blockH < 40.dp
            Column(
                Modifier
                    .zIndex(if (dragging) 5f else 1f)
                    .offset(x = 56.dp + laneW * lane.lane, y = HOUR * ((st - h0 * 60) / 60f))
                    .offset { IntOffset(0, if (dragging) ((newStart - st) / 60f * hourPx).roundToInt() else 0) }
                    .width(laneW - 4.dp)
                    .height(maxOf(22.dp, HOUR * ((if (resizeDy != 0f) newEnd - st else en - st) / 60f) - 2.dp))
                    .clip(RoundedCornerShape(6.dp))
                    .background(if (isNow || app.highlight == inst.key) t.accentSoft else t.raised)
                    .border(1.dp, if (dragging || app.highlight == inst.key) t.accent else t.border, RoundedCornerShape(6.dp))
                    .pointerInputDrag(
                        key = inst.key,
                        onStart = { dragging = true; lastStep = 0; haptic.performHapticFeedback(HapticFeedbackType.LongPress) },
                        onDrag = { d ->
                            dy += d
                            val step = snap(dy / hourPx * 60f)
                            if (step != lastStep) { lastStep = step; haptic.performHapticFeedback(HapticFeedbackType.SegmentFrequentTick) }
                        },
                        onEnd = {
                            val i = cur
                            val toTasks = isAbove(i)
                            val ns = movedStart(i)
                            dragging = false; dy = 0f
                            if (toTasks) onDropToTasks(i)
                            else if (ns != startOf(i)) app.editInst(i, Patch(time = Dates.fromMinutes(ns) to Dates.fromMinutes(ns + lenOf(i))), "moved")
                        },
                        onCancel = { dragging = false; dy = 0f },
                    )
                    .clickable { app.editing = inst.key }
                    .padding(horizontal = 8.dp, vertical = 3.dp),
            ) {
                val label = if (aboveGrid) "→ day task" else "${Dates.fromMinutes(newStart)}–${Dates.fromMinutes(newEnd)}"
                val labelColor = if (dragging || resizeDy != 0f) t.accent else t.muted
                val rem = s.reminders.values.firstOrNull { !it.deleted && it.itemId == inst.item.id }
                val marks = (if (inst.item.repeat != null) "  ↻" else "") + (rem?.let { "  @" + QuickAdd.formatReminder(it.offsetMinutes, it.atTime) } ?: "")
                if ((if (resizeDy != 0f) newEnd - st else en - st) < 45) {
                    // short block: one line
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(if (dragging || resizeDy != 0f) label else Dates.fromMinutes(newStart), fontFamily = Mono, fontSize = 11.sp, color = labelColor)
                        Text(
                            "  " + inst.title, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                            color = if (inst.done) t.muted else t.text, modifier = Modifier.weight(1f, fill = false),
                        )
                        Text(marks, fontSize = 11.sp, color = t.muted, fontFamily = Mono, maxLines = 1)
                    }
                } else {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(label, fontFamily = Mono, fontSize = 11.sp, color = labelColor)
                        Text(marks, fontSize = 11.sp, color = t.muted, fontFamily = Mono, maxLines = 1)
                    }
                    Text(
                        inst.title, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis,
                        color = if (inst.done) t.muted else t.text,
                    )
                }
            }
            // resize handle on the bottom edge
            if (!dragging) Box(
                Modifier
                    .zIndex(6f)
                    // from the block's drawn bottom; a short block keeps most of itself for taps
                    .offset(x = 56.dp + laneW * lane.lane, y = HOUR * ((st - h0 * 60) / 60f) + blockH - if (shortBlock) 5.dp else 14.dp)
                    .offset { IntOffset(0, resizeDy.roundToInt().coerceAtLeast(-(((en - st - 15) / 60f) * hourPx).roundToInt())) }
                    .width(laneW - 4.dp)
                    .height(if (shortBlock) 10.dp else 16.dp)
                    .pointerInputResize(
                        key = inst.key,
                        onDrag = { d ->
                            resizeDy += d
                            val step = snap(resizeDy / hourPx * 60f)
                            if (step != lastStep) { lastStep = step; haptic.performHapticFeedback(HapticFeedbackType.SegmentFrequentTick) }
                        },
                        onEnd = {
                            val i = cur
                            val ne = resizedEnd(i)
                            resizeDy = 0f
                            if (ne != startOf(i) + lenOf(i)) app.editInst(i, Patch(time = i.start to Dates.fromMinutes(ne)), "resized")
                        },
                    ),
                contentAlignment = Alignment.Center,
            ) {
                Box(Modifier.width(28.dp).height(3.dp).clip(RoundedCornerShape(2.dp)).background(t.muted.copy(alpha = 0.5f)))
            }
        }
    }
}

private fun Modifier.pointerInputDrag(
    key: Any, onStart: () -> Unit, onDrag: (Float) -> Unit, onEnd: () -> Unit, onCancel: () -> Unit,
) = this.then(
    Modifier.pointerInput(key) {
        detectDragGesturesAfterLongPress(
            onDragStart = { onStart() },
            onDrag = { change, amount -> change.consume(); onDrag(amount.y) },
            onDragEnd = onEnd,
            onDragCancel = onCancel,
        )
    },
)

private fun Modifier.pointerInputResize(key: Any, onDrag: (Float) -> Unit, onEnd: () -> Unit) = this.then(
    Modifier.pointerInput(key) {
        detectVerticalDragGestures(
            onVerticalDrag = { change, amount -> change.consume(); onDrag(amount) },
            onDragEnd = onEnd,
            onDragCancel = onEnd,
        )
    },
)

/** A day-task row; long-press drag reorders, or drops into the hour grid below. */
@Composable
fun InstanceRow(
    app: AppState,
    inst: Instance,
    section: String,
    modifier: Modifier = Modifier,
) {
    val t = LocalTokens.current
    val reminder = app.repo.state.value.reminders.values.firstOrNull { !it.deleted && it.itemId == inst.item.id }
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .background(if (app.highlight == inst.key) t.accentSoft else androidx.compose.ui.graphics.Color.Transparent)
            .clickable { app.editing = inst.key }
            .padding(start = 4.dp, end = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CheckBox(inst.done, { app.toggleInst(inst) })
        if (inst.start != null) {
            Text("${inst.start}–${inst.end ?: ""}", fontFamily = Mono, fontSize = 12.sp, color = t.muted)
            Spacer(Modifier.width(8.dp))
        }
        Text(
            inst.title, Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis,
            color = if (inst.done) t.muted else t.text,
        )
        if (section == "overdue") Badge("overdue", danger = true)
        if (section == "carried") Badge("from " + Dates.parse(inst.date).let { "${it.dayOfMonth}/${it.monthValue}" })
        if (inst.item.repeat != null) Text(" ↻", color = t.muted, fontSize = 12.sp)
        if (reminder != null) Text(" @" + QuickAdd.formatReminder(reminder.offsetMinutes, reminder.atTime), color = t.muted, fontSize = 11.sp, fontFamily = Mono)
    }
}

/** Bottom quick-add field using the quick-add syntax. */
@Composable
fun QuickAddBar(
    placeholder: String,
    modifier: Modifier = Modifier,
    prefill: String? = null,
    onPrefillTaken: () -> Unit = {},
    onTextChange: (String) -> Unit = {},
    onAdd: (String) -> Unit,
) {
    val t = LocalTokens.current
    var value by remember { mutableStateOf(TextFieldValue("")) }
    val focus = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    // a tap on an empty slot hands us "14:30-15:30 ": cursor after it, keyboard up
    LaunchedEffect(prefill) {
        if (prefill == null) return@LaunchedEffect
        value = TextFieldValue(prefill, TextRange(prefill.length))
        focus.requestFocus()
        // still focused from the last entry (Back only hides the keyboard): focus alone won't show it
        keyboard?.show()
        onPrefillTaken()
    }
    val submit = {
        if (value.text.isNotBlank()) onAdd(value.text.trim())
        value = TextFieldValue("")
        onTextChange("")
    }
    Box(modifier.fillMaxWidth()) {
        TextField(
            value = value,
            onValueChange = { if (it.text != value.text) onTextChange(it.text); value = it },
            placeholder = { Text(placeholder, color = t.muted, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            modifier = Modifier.fillMaxWidth().focusRequester(focus),
            colors = TextFieldDefaults.colors(
                focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent,
                focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent, cursorColor = t.accent,
            ),
        )
    }
}

/** Finds an instance by key: an item id, or "seriesId:originalDate". */
fun findInstance(app: AppState, key: String): Instance? {
    val s = app.repo.state.value
    val c = key.indexOf(':')
    if (c < 0) return s.agenda[key]?.takeIf { !it.deleted }?.let(Agenda::single)
    val series = s.agenda[key.substring(0, c)]?.takeIf { !it.deleted } ?: return null
    return Agenda.occurrence(series, key.substring(c + 1), s.occurrences[key])
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AgendaEditSheet(app: AppState, key: String) {
    val inst = remember(key) { findInstance(app, key) } ?: run { app.editing = null; return }
    val t = LocalTokens.current
    val reminder = remember(key) { app.repo.state.value.reminders.values.firstOrNull { !it.deleted && it.itemId == inst.item.id } }
    var title by remember { mutableStateOf(inst.title) }
    var date by remember { mutableStateOf(inst.date) }
    var time by remember { mutableStateOf(inst.start?.let { "$it-${inst.end ?: ""}" } ?: "") }
    var notes by remember { mutableStateOf(inst.notes) }
    var rollover by remember { mutableStateOf(inst.item.rollover) }
    var rem by remember { mutableStateOf(reminder?.let { QuickAdd.formatReminder(it.offsetMinutes, it.atTime) } ?: "") }
    var repeat by remember { mutableStateOf(inst.item.repeat?.let(QuickAdd::formatRepeat) ?: "") }
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    fun save() {
        app.editing = null
        var p = Patch()
        if (title.isNotBlank() && title.trim() != inst.title) p = p.copy(title = title.trim())
        if (notes != inst.notes) p = p.copy(notes = notes)
        if (date != inst.date && Dates.isLocalDate(date)) p = p.copy(date = date)
        val curTime = inst.start?.let { "$it-${inst.end ?: ""}" } ?: ""
        if (time.trim() != curTime) {
            if (time.isBlank()) p = p.copy(time = null to null)
            else QuickAdd.parseTimeRange(time.trim(), true)?.let { p = p.copy(time = it.first to it.second) } ?: app.message("Not a time: $time")
        }
        if (p != Patch()) app.editInst(inst, p, "saved")
        val series = app.repo.state.value.agenda[inst.item.id]
        if (series != null && rollover != series.rollover) app.repo.commit(listOf(series.copy(rollover = rollover)), "rollover")
        val rv = rem.trim()
        if (rv != (reminder?.let { QuickAdd.formatReminder(it.offsetMinutes, it.atTime) } ?: "")) {
            if (rv.isEmpty()) reminder?.let { app.repo.commit(listOf(it.copy(deleted = true)), "reminder") }
            else QuickAdd.parseReminder(rv)?.let { spec ->
                app.repo.commit(listOf(reminder?.copy(offsetMinutes = spec.offsetMinutes, atTime = spec.atTime)
                    ?: Reminder(id = uuidv7(), itemId = inst.item.id, offsetMinutes = spec.offsetMinutes, atTime = spec.atTime)), "reminder")
            } ?: app.message("Not a reminder: $rv")
        }
        val rp = repeat.trim()
        if (rp != (inst.item.repeat?.let(QuickAdd::formatRepeat) ?: "")) {
            val cur = app.repo.state.value.agenda[inst.item.id]
            if (cur != null) {
                if (rp.isEmpty()) app.repo.commit(
                    listOf(cur.copy(repeat = null, date = inst.date)) + app.repo.ops.occurrencesOf(cur.id).map { it.copy(deleted = true) }, "repeat off",
                ) else {
                    val start = if (cur.repeat != null) cur.date else inst.date
                    QuickAdd.parseRepeat(rp, start)?.let { app.repo.commit(listOf(cur.copy(date = start, repeat = it)), "repeat") }
                        ?: app.message("Not a repeat: $rp")
                }
            }
        }
    }

    ModalBottomSheet(onDismissRequest = { save() }, sheetState = sheet, containerColor = t.surface) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(if (inst.isOccurrence) "Repeating event" else if (inst.start != null) "Event" else "Day task", color = t.muted, fontSize = 12.sp)
            OutlinedTextField(title, { title = it }, Modifier.fillMaxWidth(), label = { Text("Title") }, singleLine = true)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(date, { date = it }, Modifier.weight(1f), label = { Text("Date") }, singleLine = true)
                OutlinedTextField(time, { time = it }, Modifier.weight(1f), label = { Text("Time") }, placeholder = { Text("14:00-15:00") }, singleLine = true)
            }
            OutlinedTextField(notes, { notes = it }, Modifier.fillMaxWidth().heightIn(min = 100.dp), label = { Text("Notes") })
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(rem, { rem = it }, Modifier.weight(1f), label = { Text("Reminder") }, placeholder = { Text("-15 / 9:30") }, singleLine = true)
                OutlinedTextField(repeat, { repeat = it }, Modifier.weight(1f), label = { Text("Repeat") }, placeholder = { Text("mon,wed") }, singleLine = true)
            }
            if (time.isBlank()) Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Roll over if unfinished", Modifier.weight(1f))
                Switch(rollover, { rollover = it })
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { app.editing = null; app.deleteInst(inst) }) { Text("Delete", color = t.danger) }
                OutlinedButton(onClick = { date = Dates.addDays(if (inst.date < app.today) app.today else inst.date, 1) }) { Text("Tomorrow") }
                Spacer(Modifier.weight(1f))
                Button(onClick = { save() }) { Text("Save") }
            }
        }
    }
}

/** Places a day task between neighbours in a list (by sortKey). */
fun reorderedKey(list: List<Instance>, from: Int, to: Int): String {
    val rest = list.filterIndexed { i, _ -> i != from }
    val a = rest.getOrNull(to - 1)?.item?.sortKey
    val b = rest.getOrNull(to)?.item?.sortKey
    return SortKey.safeBetween(a, b)
}

fun newDayTask(date: String, title: String, sortKey: String, rollover: Boolean) =
    AgendaItem(id = uuidv7(), date = date, title = title, sortKey = sortKey, rollover = rollover)
