package app.planner.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.planner.R
import app.planner.core.QuickAdd
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.geometry.Offset
import androidx.compose.animation.core.animateFloatAsState
import androidx.activity.compose.BackHandler
import dev.chrisbanes.haze.HazeInput
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.glass.GlassStyle
import dev.chrisbanes.haze.glass.hazeGlass
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/** Height of the floating dock: scrolling content leaves this much room at its end. */
val LocalDockInset = compositionLocalOf { 0.dp }

/** Frosted, refracting glass over whatever scrolls behind (Haze; flat tint where unsupported). */
@Composable
fun Modifier.glass(haze: HazeState, radius: Dp): Modifier {
    val t = LocalTokens.current
    return hazeGlass(
        HazeInput.Sources(haze),
        style = GlassStyle {
            shape(RoundedCornerShape(radius))
            tint(t.surface.copy(alpha = 0.45f))
            fallbackColor(t.surface.copy(alpha = 0.94f))
        },
    )
}

/** The pill's look: a lit glass bead (neutral for the tab bar, accent for days). */
@Composable
fun PillLook(modifier: Modifier, accent: Boolean) {
    val t = LocalTokens.current
    val base = if (accent) t.accent else Color.White
    Box(
        modifier
            .background(Brush.verticalGradient(listOf(base.copy(alpha = if (accent) 0.30f else 0.17f), base.copy(alpha = if (accent) 0.12f else 0.06f))), RoundedCornerShape(50))
            .border(1.dp, Brush.verticalGradient(listOf(base.copy(alpha = 0.55f), base.copy(alpha = 0.06f))), RoundedCornerShape(50)),
    )
}

/**
 * A row of `count` equal cells with a pill under the selected one. The pill slides like a drop
 * of liquid (its leading edge springs ahead, the trailing one catches up), and can be dragged:
 * it follows the finger, ticks on each cell, and lands on the cell let go over.
 * `jump` changing makes the pill snap instead of slide (e.g. a new week).
 */
@Composable
fun LiquidSelector(
    count: Int,
    selected: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
    accent: Boolean = false,
    jump: Any? = null,
    onScrub: ((Int) -> Unit)? = null,
    item: @Composable (index: Int, active: Boolean) -> Unit,
) {
    val density = LocalDensity.current
    val haptic = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    val select by rememberUpdatedState(onSelect)
    val scrub by rememberUpdatedState(onScrub)
    BoxWithConstraints(modifier) {
        val w = constraints.maxWidth.toFloat()
        val cell = w / count
        val inset = with(density) { 4.dp.toPx() }
        val start = selected.coerceAtLeast(0)
        val left = remember { Animatable(start * cell + inset) }
        val right = remember { Animatable((start + 1) * cell - inset) }
        val press = remember { Animatable(0f) }
        var dragging by remember { mutableStateOf(false) }
        var hover by remember { mutableIntStateOf(selected) }
        var lastJump by remember { mutableStateOf(jump) }
        val fast = spring<Float>(dampingRatio = 0.7f, stiffness = 650f)
        val slow = spring<Float>(dampingRatio = 0.82f, stiffness = 220f)

        fun slideTo(l: Float, r: Float) {
            val right2 = (l + r) / 2 > (left.value + right.value) / 2
            scope.launch { left.animateTo(l, if (right2) slow else fast) }
            scope.launch { right.animateTo(r, if (right2) fast else slow) }
        }
        fun cellEdges(i: Int) = (i * cell + inset) to ((i + 1) * cell - inset)

        LaunchedEffect(selected, cell, jump) {
            if (dragging || selected < 0) return@LaunchedEffect
            val (l, r) = cellEdges(selected)
            if (jump != lastJump) {
                lastJump = jump
                left.snapTo(l); right.snapTo(r)
            } else slideTo(l, r)
        }

        fun follow(x: Float) {
            val half = cell / 2 * 1.08f
            val l = (x - half).coerceIn(0f, w - 2 * half)
            slideTo(l, l + 2 * half)
            val i = (x / cell).toInt().coerceIn(0, count - 1)
            if (i != hover) {
                hover = i
                haptic.performHapticFeedback(HapticFeedbackType.SegmentFrequentTick)
                scrub?.invoke(i)
            }
        }

        Box(
            Modifier.fillMaxSize().pointerInput(count, cell) {
                var x = 0f
                detectHorizontalDragGestures(
                    onDragStart = { o ->
                        dragging = true; hover = (o.x / cell).toInt().coerceIn(0, count - 1); x = o.x
                        scope.launch { press.animateTo(1f, spring(dampingRatio = 0.6f, stiffness = 500f)) }
                        follow(x)
                    },
                    onHorizontalDrag = { change, dx -> change.consume(); x += dx; follow(x) },
                    onDragEnd = {
                        dragging = false
                        scope.launch { press.animateTo(0f, spring(dampingRatio = 0.5f, stiffness = 400f)) }
                        val (l, r) = cellEdges(hover)
                        slideTo(l, r)
                        select(hover)
                    },
                    onDragCancel = {
                        dragging = false
                        scope.launch { press.animateTo(0f) }
                        val (l, r) = cellEdges(selected.coerceAtLeast(0))
                        slideTo(l, r)
                    },
                )
            },
        ) {
            PillLook(
                Modifier
                    .offset { IntOffset(left.value.roundToInt(), 0) }
                    .width(with(density) { (right.value - left.value).coerceAtLeast(0f).toDp() })
                    .fillMaxHeight()
                    .padding(vertical = 3.dp)
                    .graphicsLayer {
                        alpha = if (selected < 0 && !dragging) 0f else 1f
                        // pressed: the drop swells a little, more upward than sideways
                        scaleX = 1f + 0.05f * press.value
                        scaleY = 1f + 0.14f * press.value
                    },
                accent,
            )
            Row(Modifier.fillMaxSize()) {
                repeat(count) { i ->
                    Box(
                        Modifier
                            .weight(1f)
                            .fillMaxHeight()
                            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { select(i) },
                        contentAlignment = Alignment.Center,
                    ) { item(i, if (dragging) i == hover else i == selected) }
                }
            }
        }
    }
}

private val TABS = listOf(
    Screen.TODAY to R.drawable.ic_today, Screen.TODO to R.drawable.ic_todo,
    Screen.AGENDA to R.drawable.ic_agenda, Screen.HABITS to R.drawable.ic_habits,
    Screen.MEALS to R.drawable.ic_meals,
)

/**
 * The floating glass dock: the tab bar with a + at its end. + opens the screen's quick-add field
 * above it (with a preview of what quick-add understood). Content scrolls behind it; scrolling down
 * slides it away, scrolling up brings it back. With the keyboard up the tab bar steps aside and the
 * field rides the keyboard.
 */
@OptIn(ExperimentalLayoutApi::class, ExperimentalFoundationApi::class)
@Composable
fun GlassDock(app: AppState, haze: HazeState, modifier: Modifier = Modifier) {
    val t = LocalTokens.current
    val imeUp = WindowInsets.isImeVisible
    var wasImeUp by remember { mutableStateOf(false) }
    // the keyboard going away closes the field, and drops the box of an entry that was being added
    LaunchedEffect(imeUp) {
        if (!imeUp) {
            app.draftSlot = null
            if (wasImeUp) app.addOpen = false
        }
        wasImeUp = imeUp
    }
    // a tap on an empty slot or "tap to add" hands the field its text: open it
    LaunchedEffect(app.quickAddPrefill) { if (app.quickAddPrefill != null) { app.addOpen = true; app.dockHidden = false } }
    LaunchedEffect(app.screen, app.mealsTab) { app.addOpen = false; app.dockHidden = false }
    BackHandler(enabled = app.addOpen) { app.addOpen = false; app.draftSlot = null }

    val field: Pair<String, (String) -> Unit>? = when {
        app.searching -> null
        app.screen == Screen.TODAY -> "Add for today — try 9:30 Call" to { s -> app.quickAdd(s, app.today) }
        app.screen == Screen.AGENDA -> {
            val day = if (app.agendaDate == app.today) "today" else shortDate(app.agendaDate)
            "Add to $day — try 14:00 Dentist" to { s -> app.quickAdd(s, app.agendaDate) }
        }
        app.screen == Screen.TODO -> "Add a task" to { s -> app.addTask(s) }
        app.screen == Screen.HABITS -> "New habit — e.g. Gym 3/w or Read 10/m" to { s -> app.addHabit(s) }
        app.shopping -> "Add to the list — try 2 milk" to { s -> app.addShop(s) }
        app.screen == Screen.MEALS && app.mealsTab == MealsTab.HOME -> "What you have — try 1 kg rice" to { s -> app.addHome(s) }
        app.screen == Screen.MEALS && app.mealsTab == MealsTab.RECIPES -> "New recipe — its name" to { s -> app.addRecipe(s) }
        else -> null
    }
    val agendaLike = app.screen == Screen.TODAY || app.screen == Screen.AGENDA
    var preview by remember(app.screen) { mutableStateOf<QuickAdd.Description?>(null) }
    var shopText by remember(app.screen, app.mealsTab) { mutableStateOf("") }

    val density = LocalDensity.current
    var height by remember { mutableIntStateOf(0) }
    val hide by animateFloatAsState(if (app.dockHidden && !app.addOpen && !imeUp) 1f else 0f, spring(stiffness = 500f), label = "dock")
    Column(
        modifier
            .fillMaxWidth()
            .onSizeChanged { height = it.height }
            .graphicsLayer { translationY = hide * (height + with(density) { 24.dp.toPx() }) }
            .windowInsetsPadding(WindowInsets.navigationBars.union(WindowInsets.ime))
            .padding(horizontal = 20.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (field != null && app.addOpen) key(app.screen, app.mealsTab) {
            if (app.shopping) ShopSuggestions(app, haze, shopText) { shopText = "" }
            preview?.takeIf { agendaLike && (it.parts.isNotEmpty() || it.problems.isNotEmpty()) }?.let { p ->
                Text(
                    buildAnnotatedString {
                        append(p.parts.joinToString(" · "))
                        p.problems.forEach { pr ->
                            if (length > 0) append(" · ")
                            withStyle(SpanStyle(color = t.danger)) { append(pr) }
                        }
                    },
                    color = t.text, fontSize = 13.sp, maxLines = 2,
                    modifier = Modifier.glass(haze, 14.dp).padding(horizontal = 14.dp, vertical = 8.dp),
                )
            }
            QuickAddBar(
                field.first,
                modifier = Modifier.glass(haze, 26.dp),
                prefill = app.quickAddPrefill,
                onPrefillTaken = { app.quickAddPrefill = null },
                onTextChange = {
                    if (agendaLike) app.draftTextChanged(it)
                    if (app.shopping) shopText = it
                    preview = if (agendaLike && it.isNotBlank()) QuickAdd.describe(it, if (app.screen == Screen.TODAY) app.today else app.agendaDate) else null
                },
                onAdd = { field.second(it); app.draftSlot = null },
                onEmptyDone = { app.addOpen = false },
            )
        }
        if (!imeUp) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val sel = TABS.indexOfFirst { it.first == app.screen }
            LiquidSelector(
                count = TABS.size,
                selected = if (sel < 0) -1 else sel,
                onSelect = { app.screen = TABS[it].first },
                modifier = Modifier.weight(1f).height(52.dp).glass(haze, 26.dp).padding(horizontal = 3.dp),
            ) { i, active ->
                val (s, icon) = TABS[i]
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(painterResource(icon), s.label, tint = if (active) t.accent else t.muted, modifier = Modifier.size(19.dp))
                    Text(s.label, fontSize = 10.sp, lineHeight = 12.sp, color = if (active) t.text else t.muted)
                }
            }
            if (field != null) Box(
                Modifier
                    .size(52.dp)
                    .glass(haze, 26.dp)
                    .clickable {
                        if (app.addOpen) app.addOpen = false
                        else app.quickAddPrefill = "" // opens the field with the keyboard
                    },
                contentAlignment = Alignment.Center,
            ) {
                Icon(painterResource(R.drawable.ic_plus), if (app.addOpen) "Close" else field.first.substringBefore(" —"), tint = t.accent,
                    modifier = Modifier.size(22.dp).graphicsLayer { rotationZ = if (app.addOpen) 45f else 0f })
            }
        }
    }
}

/**
 * Scrolling down (content moving up) slides the dock away; scrolling up, or hitting the end of the
 * list, brings it back. Attach to the screens' container.
 */
@Composable
fun rememberDockScroll(app: AppState): NestedScrollConnection {
    val threshold = with(LocalDensity.current) { 24.dp.toPx() }
    return remember(app) {
        object : NestedScrollConnection {
            var down = 0f
            override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
                if (source != NestedScrollSource.UserInput) return Offset.Zero
                when {
                    consumed.y < 0 -> { down -= consumed.y; if (down > threshold) app.dockHidden = true }
                    consumed.y > 0 -> { down = 0f; app.dockHidden = false }
                    available.y < 0 -> { down = 0f; app.dockHidden = false } // at the end: nothing left to hide for
                }
                return Offset.Zero
            }
        }
    }
}
