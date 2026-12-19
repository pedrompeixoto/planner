package app.planner.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.sp

// Graphite + Amber (spec/theme.md). Dark only.
@Immutable
data class Tokens(
    val bg: Color,
    val surface: Color,
    val raised: Color,
    val border: Color = Color(0xFF2C313C),
    /** empty past habit cells and other non-text marks that must stay visible: 3:1 on bg */
    val borderStrong: Color = Color(0xFF5A6170),
    val text: Color = Color(0xFFE6E8EE),
    val muted: Color = Color(0xFF9AA1AE),
    val accent: Color = Color(0xFFF5A524),
    val accentSoft: Color = Color(0x2EF5A524),
    val done: Color = Color(0xFF4ADE80),
    val doneSoft: Color = Color(0x2E4ADE80),
    val danger: Color = Color(0xFFF87171),
    val dangerSoft: Color = Color(0x24F87171),
)

val Graphite = Tokens(bg = Color(0xFF0F1115), surface = Color(0xFF171A21), raised = Color(0xFF222631))
val TrueBlack = Tokens(bg = Color(0xFF000000), surface = Color(0xFF0B0B0D), raised = Color(0xFF1A1C22))

val LocalTokens = staticCompositionLocalOf { Graphite }
val Mono = FontFamily.Monospace

@Composable
fun PlannerTheme(trueBlack: Boolean, content: @Composable () -> Unit) {
    val t = if (trueBlack) TrueBlack else Graphite
    val scheme = darkColorScheme(
        primary = t.accent,
        onPrimary = t.bg,
        secondary = t.accent,
        background = t.bg,
        onBackground = t.text,
        surface = t.surface,
        onSurface = t.text,
        surfaceVariant = t.raised,
        onSurfaceVariant = t.muted,
        surfaceContainer = t.surface,
        surfaceContainerHigh = t.raised,
        surfaceContainerHighest = t.raised,
        surfaceContainerLow = t.surface,
        outline = t.border,
        outlineVariant = t.border,
        error = t.danger,
    )
    CompositionLocalProvider(LocalTokens provides t) {
        MaterialTheme(colorScheme = scheme, typography = MaterialTheme.typography.copy(
            bodyLarge = TextStyle(fontSize = 16.sp),
            bodyMedium = TextStyle(fontSize = 14.sp),
        ), content = content)
    }
}
