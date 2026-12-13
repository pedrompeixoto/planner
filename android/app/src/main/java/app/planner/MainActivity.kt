package app.planner

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import app.planner.ui.AppState
import app.planner.ui.LocalTokens
import app.planner.ui.PlannerTheme
import app.planner.ui.Root
import app.planner.ui.Screen
import app.planner.ui.TrueBlack

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(TrueBlack.bg.toArgb()),
            navigationBarStyle = SystemBarStyle.dark(TrueBlack.bg.toArgb()),
        )
        val app = application as PlannerApplication
        setContent {
            val scope = rememberCoroutineScope()
            val state = remember { AppState(app.repo, app.sync, scope) }
            val loaded by app.repo.loaded.collectAsState()
            PlannerTheme(trueBlack = state.trueBlack) {
                BackHandler(enabled = state.screen != Screen.TODAY) { state.screen = Screen.TODAY }
                if (loaded) Root(state) else Box(Modifier.fillMaxSize().background(LocalTokens.current.bg))
            }
        }
    }
}
