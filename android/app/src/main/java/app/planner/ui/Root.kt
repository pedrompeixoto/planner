package app.planner.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.LaunchedEffect
import kotlinx.coroutines.delay
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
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
    Scaffold(
        containerColor = t.bg,
        topBar = {
            TopAppBar(
                title = { Text(app.screen.label, fontWeight = FontWeight.SemiBold, fontSize = 20.sp) },
                actions = {
                    val (color, label) = when (status) {
                        SyncStatus.OFF -> t.muted to "local"
                        SyncStatus.SYNCING -> t.accent to "syncing"
                        SyncStatus.ERROR -> t.danger to "error"
                        SyncStatus.IDLE -> t.done to "synced"
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if ((app.screen == Screen.TODO || app.screen == Screen.AGENDA) && !app.searching) {
                            IconButton(onClick = { app.searching = true }) {
                                Icon(painterResource(R.drawable.ic_search), if (app.screen == Screen.TODO) "Search todos" else "Search agenda", tint = t.muted)
                            }
                        }
                        Text("● $label", color = color, fontSize = 12.sp, fontFamily = Mono)
                        Spacer(Modifier.width(4.dp))
                        IconButton(onClick = { app.screen = Screen.SETTINGS }) {
                            Icon(painterResource(R.drawable.ic_settings), "Settings", tint = t.muted)
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = t.bg, titleContentColor = t.text),
            )
        },
        bottomBar = {
            NavigationBar(containerColor = t.surface) {
                listOf(
                    Screen.TODAY to R.drawable.ic_today, Screen.TODO to R.drawable.ic_todo,
                    Screen.AGENDA to R.drawable.ic_agenda, Screen.HABITS to R.drawable.ic_habits,
                ).forEach { (s, icon) ->
                    NavigationBarItem(
                        selected = app.screen == s,
                        onClick = { app.screen = s },
                        icon = { Icon(painterResource(icon), s.label) },
                        label = { Text(s.label) },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = t.accent, selectedTextColor = t.text, indicatorColor = t.raised,
                            unselectedIconColor = t.muted, unselectedTextColor = t.muted,
                        ),
                    )
                }
            }
        },
        snackbarHost = { SnackbarHost(app.snackbar) },
    ) { pad: PaddingValues ->
        Column(Modifier.fillMaxSize().padding(pad).consumeWindowInsets(pad)) {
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
                Screen.SETTINGS -> SettingsScreen(app)
            } }
        }
    }
    app.editing?.let { AgendaEditSheet(app, it) }
    // a highlight from search fades after a moment
    LaunchedEffect(app.highlight) {
        if (app.highlight != null) {
            delay(2_500)
            app.highlight = null
        }
    }
    app.scopeAsk?.let { d -> ScopeDialog(app.scopeDeleting) { d.complete(it) } }
    app.confirmAsk?.let { c -> ConfirmDialog(c.text, c.alt) { c.answer.complete(it) } }
}
