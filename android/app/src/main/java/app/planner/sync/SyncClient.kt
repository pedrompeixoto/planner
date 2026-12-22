package app.planner.sync

import app.planner.core.PlannerJson
import app.planner.data.Repo
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long

/** The worker answered with an error. */
class HttpError(val code: Int, text: String) : IllegalStateException("$code $text")

enum class SyncStatus { OFF, IDLE, SYNCING, ERROR }

/** spec/sync-protocol.md, same rules as the web client. Never on the UI thread. */
class SyncClient(private val repo: Repo, private val onSynced: () -> Unit) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val mutex = Mutex()
    private var debounce: Job? = null
    private var retry: Job? = null
    private var backoff = 2_000L

    private val _status = MutableStateFlow(if (configured()) SyncStatus.IDLE else SyncStatus.OFF)
    val status: StateFlow<SyncStatus> = _status
    private val _error = MutableStateFlow("")
    val error: StateFlow<String> = _error

    fun configured() = repo.prefs.serverUrl.isNotBlank() && repo.prefs.token.isNotBlank()

    init {
        repo.onLocalWrite {
            debounce?.cancel()
            debounce = scope.launch {
                delay(2_000)
                syncNow()
            }
        }
    }

    fun requestSync() {
        scope.launch { syncNow() }
    }

    suspend fun syncNow(): Boolean = mutex.withLock {
        if (!configured()) {
            _status.value = SyncStatus.OFF
            return@withLock false
        }
        retry?.cancel()
        _status.value = SyncStatus.SYNCING
        try {
            repo.load()
            var cursor = repo.prefs.cursor
            while (true) {
                val pending = repo.pending()
                val changes = pending.take(200)
                val body = JsonObject(
                    mapOf(
                        "deviceId" to JsonPrimitive(repo.prefs.deviceId),
                        "cursor" to JsonPrimitive(cursor),
                        "changes" to JsonArray(changes),
                    ),
                )
                val t0 = System.currentTimeMillis()
                val res = post(repo.prefs.serverUrl.trimEnd('/') + "/sync", body.toString())
                val t1 = System.currentTimeMillis()
                val data = PlannerJson.parseToJsonElement(res).jsonObject
                repo.prefs.clockOffset = data["serverTime"]!!.jsonPrimitive.long - (t0 + t1) / 2
                repo.acknowledge(changes)
                repo.applyRemote(data["changes"]!!.jsonArray.map { it.jsonObject })
                cursor = data["cursor"]!!.jsonPrimitive.long
                repo.prefs.cursor = cursor
                if (!data["more"]!!.jsonPrimitive.boolean && pending.size <= 200) break
            }
            repo.flush()
            backoff = 2_000
            _error.value = ""
            repo.prefs.lastSyncAt = System.currentTimeMillis()
            _status.value = SyncStatus.IDLE
            onSynced()
            true
        } catch (e: Exception) {
            _error.value = e.message ?: e.javaClass.simpleName
            _status.value = SyncStatus.ERROR
            val wait = backoff
            backoff = minOf(backoff * 5 / 2, 5 * 60_000L)
            retry = scope.launch {
                delay(wait)
                syncNow()
            }
            false
        }
    }

    /** A question for the AI in the worker ("/aisles", "/review"): it can take a while, and changes nothing. */
    suspend fun ask(path: String, body: String): String = post(repo.prefs.serverUrl.trimEnd('/') + path, body, 90_000)

    private suspend fun post(url: String, body: String, timeout: Int = 20_000): String = withContext(Dispatchers.IO) {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"
            c.connectTimeout = 10_000
            c.readTimeout = timeout
            c.doOutput = true
            c.setRequestProperty("Authorization", "Bearer ${repo.prefs.token}")
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body.toByteArray()) }
            val code = c.responseCode
            val stream = if (code in 200..299) c.inputStream else c.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            if (code !in 200..299) throw HttpError(code, text.take(200))
            text
        } finally {
            c.disconnect()
        }
    }
}
