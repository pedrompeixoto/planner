package app.planner.ui

import androidx.activity.compose.BackHandler
import dev.chrisbanes.haze.rememberHazeState
import dev.chrisbanes.haze.hazeSource
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.material3.TextButton
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.LaunchedEffect
import kotlinx.coroutines.delay
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.planner.R
import app.planner.sync.SyncStatus

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Root(app: AppState) {
    val t = LocalTokens.current
    val status by app.sync.status.collectAsState()
    val haze = rememberHazeState()
    val density = LocalDensity.current
    var dockPx by remember { mutableIntStateOf(0) }
    val dock = with(density) { dockPx.toDp() }
    Scaffold(
        containerColor = t.bg,
        topBar = {
            TopAppBar(
                title = {
                    Row {
                        Text(app.screen.label, Modifier.alignByBaseline(), fontWeight = FontWeight.SemiBold, fontSize = 20.sp)
                        // Today carries its date here rather than in a line of its own
                        if (app.screen == Screen.TODAY) Text(
                            "  " + shortDate(app.today), Modifier.alignByBaseline(), color = t.muted, fontSize = 15.sp, maxLines = 1,
                        )
                    }
                },
                actions = {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if ((app.screen == Screen.TODO || app.screen == Screen.AGENDA) && !app.searching) {
                            IconButton(onClick = { app.searching = true }) {
                                Icon(painterResource(R.drawable.ic_search), if (app.screen == Screen.TODO) "Search todos" else "Search agenda", tint = t.muted)
                            }
                        }
                        SyncBadge(app, status)
                        IconButton(onClick = { app.screen = Screen.SETTINGS }) {
                            Icon(painterResource(R.drawable.ic_settings), "Settings", tint = t.muted)
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = t.bg, titleContentColor = t.text),
            )
        },
    ) { pad: PaddingValues ->
      // content runs to the bottom edge, under the floating glass dock
      Box(Modifier.fillMaxSize().padding(top = pad.calculateTopPadding())) {
        CompositionLocalProvider(LocalDockInset provides dock) {
        Column(Modifier.fillMaxSize().hazeSource(haze).background(t.bg).nestedScroll(rememberDockScroll(app))) {
            if (app.searching) {
                BackHandler { app.closeSearch() }
                SearchBar(
                    query = app.query,
                    onQuery = { app.query = it },
                    placeholder = if (app.screen == Screen.TODO) "Search todos" else "Search agenda",
                    onClose = { app.closeSearch() },
                )
            }
            Box(Modifier.weight(1f)) { when (app.screen) {
                Screen.TODAY -> TodayScreen(app)
                Screen.TODO -> TodoScreen(app)
                Screen.AGENDA -> AgendaScreen(app)
                Screen.HABITS -> HabitsScreen(app)
                Screen.MEALS -> MealsScreen(app)
                Screen.SETTINGS -> SettingsScreen(app)
            } }
        }
        }
        GlassDock(app, haze, Modifier.align(Alignment.BottomCenter).onSizeChanged { dockPx = it.height })
        SnackbarHost(app.snackbar, Modifier.align(Alignment.BottomCenter).padding(bottom = dock))
      }
    }
    app.editing?.let { AgendaEditSheet(app, it) }
    // a new day (checked every minute, whatever screen is open) empties yesterday's cart
    LaunchedEffect(Unit) {
        while (true) {
            app.refreshToday()
            delay(60_000)
        }
    }
    LaunchedEffect(app.today) {
        app.clearStaleCart()
        // with sync set up it waits for the next sync instead (PlannerApplication)
        if (!app.sync.configured()) app.repo.runWeeklyPlan()
    }
    // a highlight from search fades after a moment
    LaunchedEffect(app.highlight) {
        if (app.highlight != null) {
            delay(2_500)
            app.highlight = null
        }
    }
    app.scopeAsk?.let { d -> ScopeDialog(app.scopeDeleting) { d.complete(it) } }
    app.cooking?.let { id -> CookedDialog(app, id) { app.cooking = null } }
    app.confirmAsk?.let { c -> ConfirmDialog(c.text, c.alt) { c.answer.complete(it) } }
}

/** Changes still waiting this long are worth mentioning; shorter is the normal debounce. */
private const val PENDING_SHOWN_AFTER_MS = 30_000L

/**
 * Quiet while all is well (synced, or sync not set up): nothing is shown. Words only when something
 * needs attention: "sync error", or changes pending for more than 30 s. Tap → Settings.
 */
@Composable
private fun SyncBadge(app: AppState, status: SyncStatus) {
    val t = LocalTokens.current
    var pending by remember { mutableIntStateOf(0) }
    var pendingSince by remember { mutableStateOf(0L) }
    var now by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            now = System.currentTimeMillis()
            pending = app.repo.pendingCount
            if (pending == 0) pendingSince = 0L else if (pendingSince == 0L) pendingSince = now
            delay(5_000)
        }
    }
    val label = when {
        status == SyncStatus.OFF -> null
        status == SyncStatus.ERROR -> "sync error"
        pendingSince > 0 && now - pendingSince > PENDING_SHOWN_AFTER_MS -> "$pending pending"
        else -> null
    } ?: return
    TextButton(onClick = { app.screen = Screen.SETTINGS }) {
        Text("● $label", color = if (status == SyncStatus.ERROR) t.danger else t.muted, fontSize = 12.sp, fontFamily = Mono)
    }
}
