package app.planner.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.planner.core.PlannerJson
import app.planner.core.Shop
import app.planner.core.ShopItem
import app.planner.core.Tidy
import app.planner.sync.HttpError
import java.net.SocketTimeoutException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Tidying the shopping list with the AI in the sync worker (plans/organize-by-aisle.md). It only runs when
 * asked to, in the background; the answer is applied as one undo step. Same as web/src/ui/ai-actions.ts.
 */
class ShopAi(private val app: AppState) {
    enum class Asking { AISLES, REVIEW }
    var asking by mutableStateOf<Asking?>(null)
        private set
    /** Suggestions waiting to be looked at. */
    var suggestions by mutableStateOf<List<Tidy.Line>>(emptyList())
        private set
    /** The review sheet is open. */
    var open by mutableStateOf(false)
        private set

    private val items get() = app.repo.state.value.shopItems
    private fun needs() = app.repo.state.value.needs(app.today)
    val needsOf = { m: Map<String, ShopItem> -> app.repo.state.value.needs(app.today, m) }
    private fun plural(n: Int, one: String) = "$n $one${if (n == 1) "" else "s"}"

    /** Asks the worker; null if it can't (said in a message). */
    private suspend fun ask(kind: Asking, path: String, body: String): String? {
        if (!app.sync.configured()) {
            app.message("Set up sync first: the AI runs in your sync worker (Settings)")
            return null
        }
        asking = kind
        try {
            return app.sync.ask(path, body)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            app.message(
                when {
                    e is HttpError && e.code == 401 -> "The sync token isn't right: check Settings"
                    e is HttpError && (e.code == 404 || e.code == 503) -> "The sync worker needs updating first: deploy it again"
                    e is HttpError && e.code == 429 -> "Today's free AI limit is used up: try again tomorrow"
                    e is HttpError -> "The AI didn't answer: try again"
                    e is SocketTimeoutException -> "The AI took too long: try again"
                    else -> "Can't reach the sync worker: the AI needs a connection"
                },
            )
            return null
        } finally {
            asking = null
        }
    }

    private inline fun <reified T> read(text: String): T? =
        runCatching { PlannerJson.decodeFromString<T>(text) }.getOrElse { app.message("The AI didn't answer: try again"); null }

    /** Picks an aisle for what has none. */
    fun organize() {
        if (asking != null) return
        val todo = Tidy.withoutAisle(items, needs())
        if (todo.isEmpty()) { app.message("Everything on the list has an aisle"); return }
        app.scope.launch {
            val body = PlannerJson.encodeToString(Tidy.AislesRequest(todo.map { it.title }, Shop.aisles(items.values)))
            val res = read<Tidy.AislesResponse>(ask(Asking.AISLES, "/aisles", body) ?: return@launch) ?: return@launch
            val writes = Tidy.aisleWrites(todo.map { it.id }, res.aisles, items, needs())
            if (writes.isEmpty()) app.message("The AI didn't know an aisle for these")
            else app.commit(writes, "organized ${plural(writes.size, "item")}")
        }
    }

    /** Looks for the same thing under two names and amounts that don't add up; opens what it suggests. */
    fun review() {
        if (asking != null) return
        if (suggestions.isNotEmpty()) { open = true; return }
        val question = Tidy.ask(items, needs())
        if (question.ids.isEmpty()) { app.message("The list is empty"); return }
        app.scope.launch {
            val res = read<Tidy.ReviewResponse>(ask(Asking.REVIEW, "/review", PlannerJson.encodeToString(question.request)) ?: return@launch) ?: return@launch
            val lines = Tidy.lines(question, res, items, needsOf)
            if (lines.isEmpty()) { app.message("The list looks good"); return@launch }
            suggestions = lines
            // not over something else you've started meanwhile
            if (app.shopping && !app.addOpen) open = true
            else app.message("The review is ready on Shopping: ${plural(lines.size, "suggestion")}")
        }
    }

    fun drop() {
        open = false
        suggestions = emptyList()
    }

    /** Writes the suggestions that were kept. */
    fun apply(lines: List<Tidy.Line>) {
        val r = Tidy.apply(lines, items, needsOf, app.repo.now())
        val left = if (r.skipped > 0) " · ${r.skipped} left out: changed meanwhile" else ""
        if (r.writes.isEmpty()) app.message("Nothing changed$left")
        else app.commit(r.writes, "applied ${plural(lines.size - r.skipped, "change")}$left")
        drop()
    }
}
