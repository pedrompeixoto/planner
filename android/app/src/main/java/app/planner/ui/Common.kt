package app.planner.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.ui.focus.focusRequester
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.foundation.Canvas
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.planner.core.Scope

@Composable
fun CheckBox(checked: Boolean, onToggle: () -> Unit, modifier: Modifier = Modifier) {
    val t = LocalTokens.current
    Box(
        modifier
            .size(36.dp)
            .clip(RoundedCornerShape(8.dp))
            .clickable(onClick = onToggle),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier
                .size(20.dp)
                .clip(RoundedCornerShape(5.dp))
                .background(if (checked) t.accent else t.bg)
                .border(1.6.dp, if (checked) t.accent else t.muted, RoundedCornerShape(5.dp)),
            contentAlignment = Alignment.Center,
        ) {
            if (checked) Canvas(Modifier.size(12.dp)) {
                val w = size.width
                val stroke = Stroke(width = 2.4.dp.toPx(), cap = StrokeCap.Round)
                drawLine(t.bg, Offset(w * 0.12f, w * 0.55f), Offset(w * 0.42f, w * 0.82f), stroke.width, cap = StrokeCap.Round)
                drawLine(t.bg, Offset(w * 0.42f, w * 0.82f), Offset(w * 0.9f, w * 0.18f), stroke.width, cap = StrokeCap.Round)
            }
        }
    }
}

@Composable
fun SectionTitle(text: String, danger: Boolean = false) {
    val t = LocalTokens.current
    Text(
        text.uppercase(),
        color = if (danger) t.danger else t.muted,
        fontSize = 11.sp,
        fontWeight = FontWeight.SemiBold,
        letterSpacing = 0.8.sp,
        modifier = Modifier.padding(start = 16.dp, top = 18.dp, bottom = 6.dp),
    )
}

@Composable
fun Badge(text: String, danger: Boolean = false) {
    val t = LocalTokens.current
    Text(
        text,
        fontSize = 11.sp,
        color = if (danger) t.danger else t.muted,
        modifier = Modifier
            .clip(RoundedCornerShape(50))
            .background(if (danger) t.dangerSoft else t.raised)
            .padding(horizontal = 8.dp, vertical = 1.dp),
    )
}

fun dots(n: Int, target: Int) = "●".repeat(minOf(n, target)) + "○".repeat(maxOf(0, target - n))

/** "Repeating event — apply to: this / following / all". When deleting it is also the confirmation. */
@Composable
fun ScopeDialog(deleting: String? = null, onPick: (Scope?) -> Unit) {
    AlertDialog(
        onDismissRequest = { onPick(null) },
        title = { Text(if (deleting != null) "Delete repeating event" else "Repeating event") },
        text = { Text(if (deleting != null) "Delete \"$deleting\":" else "Apply this change to:") },
        confirmButton = {
            Row {
                TextButton(onClick = { onPick(Scope.THIS) }) { Text("This") }
                TextButton(onClick = { onPick(Scope.FOLLOWING) }) { Text("Following") }
                TextButton(onClick = { onPick(Scope.ALL) }) { Text("All") }
            }
        },
        dismissButton = { TextButton(onClick = { onPick(null) }) { Text("Cancel") } },
    )
}

/** "Delete …?" with Delete / Cancel, and an optional third choice. */
@Composable
fun ConfirmDialog(text: String, alt: String?, onAnswer: (AppState.Answer) -> Unit) {
    val t = LocalTokens.current
    AlertDialog(
        onDismissRequest = { onAnswer(AppState.Answer.CANCEL) },
        text = { Text(text, fontSize = 16.sp) },
        confirmButton = {
            Row {
                if (alt != null) TextButton(onClick = { onAnswer(AppState.Answer.ALT) }) { Text(alt) }
                TextButton(onClick = { onAnswer(AppState.Answer.CONFIRM) }) { Text("Delete", color = t.danger) }
            }
        },
        dismissButton = { TextButton(onClick = { onAnswer(AppState.Answer.CANCEL) }) { Text("Cancel") } },
    )
}

/** Search field under the top bar; keyboard opens with it. */
@Composable
fun SearchBar(query: String, onQuery: (String) -> Unit, placeholder: String, onClose: () -> Unit) {
    val t = LocalTokens.current
    val focus = androidx.compose.runtime.remember { androidx.compose.ui.focus.FocusRequester() }
    androidx.compose.runtime.LaunchedEffect(Unit) { focus.requestFocus() }
    androidx.compose.material3.TextField(
        value = query,
        onValueChange = onQuery,
        placeholder = { Text(placeholder, color = t.muted) },
        singleLine = true,
        leadingIcon = { androidx.compose.material3.Icon(androidx.compose.ui.res.painterResource(app.planner.R.drawable.ic_search), null, tint = t.muted) },
        trailingIcon = { TextButton(onClick = onClose) { Text("✕", color = t.muted, fontSize = 16.sp) } },
        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(imeAction = androidx.compose.ui.text.input.ImeAction.Search),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).focusRequester(focus),
        shape = RoundedCornerShape(12.dp),
        colors = androidx.compose.material3.TextFieldDefaults.colors(
            focusedContainerColor = t.surface, unfocusedContainerColor = t.surface,
            focusedIndicatorColor = androidx.compose.ui.graphics.Color.Transparent,
            unfocusedIndicatorColor = androidx.compose.ui.graphics.Color.Transparent, cursorColor = t.accent,
        ),
    )
}
