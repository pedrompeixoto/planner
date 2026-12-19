package app.planner.ui

import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.DropdownMenu
import androidx.compose.foundation.layout.Box
import android.Manifest
import android.app.AlarmManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings as AndroidSettings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedSecureTextField
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.planner.core.Setting
import app.planner.reminders.ReminderScheduler
import java.text.DateFormat
import java.util.Date
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive

@Composable
fun SettingsScreen(app: AppState) {
    val t = LocalTokens.current
    val ctx = LocalContext.current
    val snap by app.repo.state.collectAsState()
    val status by app.sync.status.collectAsState()
    val error by app.sync.error.collectAsState()
    val prefs = app.repo.prefs
    var url by remember { mutableStateOf(prefs.serverUrl) }
    val token = rememberTextFieldState(prefs.token)
    var reminders by remember { mutableStateOf(prefs.reminders) }
    val notifPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (!granted) app.message("Notifications are off for Planner")
    }

    fun setting(id: String, v: JsonPrimitive) {
        val cur = snap.settings[id]
        app.repo.commit(listOf(cur?.copy(value = v, deleted = false) ?: Setting(id = id, value = v)), "setting")
    }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 16.dp + LocalDockInset.current),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("Sync", color = t.muted, fontSize = 12.sp)
        OutlinedTextField(url, { url = it.trim() }, Modifier.fillMaxWidth(), label = { Text("Server URL") },
            placeholder = { Text("https://planner-sync.example.workers.dev") }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
        OutlinedSecureTextField(token, Modifier.fillMaxWidth(), label = { Text("Token") })
        Row(verticalAlignment = Alignment.CenterVertically) {
            Button(onClick = {
                prefs.serverUrl = url.trimEnd('/')
                prefs.token = token.text.toString().trim()
                app.scope.launch { if (app.sync.syncNow()) app.message("Synced") }
            }) { Text("Save & sync") }
            Spacer(Modifier.width(12.dp))
            Column {
                Text("Status: ${status.name.lowercase()} · ${app.repo.pendingCount} pending", color = t.muted, fontSize = 12.sp)
                if (prefs.lastSyncAt > 0) Text("Last: " + DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date(prefs.lastSyncAt)), color = t.muted, fontSize = 12.sp)
            }
        }
        if (error.isNotEmpty()) Text(error, color = t.danger, fontSize = 12.sp)

        Text("Agenda", color = t.muted, fontSize = 12.sp)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("New day tasks roll over by default", Modifier.weight(1f))
            Switch(snap.rolloverDefault, { setting("rolloverDefault", JsonPrimitive(it)) })
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Ask before deleting", Modifier.weight(1f))
            Switch(snap.confirmDelete, { setting("confirmDelete", JsonPrimitive(it)) })
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Grid starts at %02d:00".format(snap.dayStartHour), Modifier.weight(1f))
            OutlinedButton(onClick = { setting("dayStartHour", JsonPrimitive((snap.dayStartHour - 1).coerceAtLeast(0))) }) { Text("−") }
            OutlinedButton(onClick = { setting("dayStartHour", JsonPrimitive((snap.dayStartHour + 1).coerceAtMost(snap.dayEndHour - 1))) }) { Text("+") }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Grid ends at %02d:00".format(snap.dayEndHour), Modifier.weight(1f))
            OutlinedButton(onClick = { setting("dayEndHour", JsonPrimitive((snap.dayEndHour - 1).coerceAtLeast(snap.dayStartHour + 1))) }) { Text("−") }
            OutlinedButton(onClick = { setting("dayEndHour", JsonPrimitive((snap.dayEndHour + 1).coerceAtMost(24))) }) { Text("+") }
        }

        Text("Meals", color = t.muted, fontSize = 12.sp)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Plan the next two weeks every", Modifier.weight(1f))
            var open by remember { mutableStateOf(false) }
            val days = listOf("Only by hand", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
            Box {
                OutlinedButton(onClick = { open = true }) { Text(days.getOrElse(snap.mealPlanDay) { days[0] }) }
                DropdownMenu(open, { open = false }, containerColor = t.surface) {
                    days.forEachIndexed { i, d -> DropdownMenuItem(text = { Text(d) }, onClick = { open = false; setting("mealPlanDay", JsonPrimitive(i)) }) }
                }
            }
        }
        Text("Starts after you make the first plan yourself. It only fills empty meals.", color = t.muted, fontSize = 12.sp)

        Text("This device", color = t.muted, fontSize = 12.sp)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("True black background", Modifier.weight(1f))
            Switch(app.trueBlack, { prefs.trueBlack = it; app.trueBlack = it })
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Reminders on this phone", Modifier.weight(1f))
            Switch(reminders, {
                reminders = it
                prefs.reminders = it
                if (it && Build.VERSION.SDK_INT >= 33) notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                ReminderScheduler.reschedule(ctx)
            })
        }
        if (Build.VERSION.SDK_INT >= 31 && !ctx.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()) {
            OutlinedButton(onClick = {
                ctx.startActivity(Intent(AndroidSettings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + ctx.packageName)))
            }) { Text("Allow exact reminder times") }
        }
        Text("Device id: ${prefs.deviceId}", color = t.muted, fontSize = 11.sp, fontFamily = Mono)
        Text("Time zone: ${snap.timeZone ?: "—"} (used by web push)", color = t.muted, fontSize = 11.sp)
    }
}
