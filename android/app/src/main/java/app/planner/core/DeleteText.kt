package app.planner.core

/** Wording of the delete confirmations; the web uses the same (web/src/ui/delete-text.ts). */
object DeleteText {
    private fun plural(n: Int, one: String) = "$n " + if (n == 1) one else one + "s"

    /** `total`: tasks removed, subtasks included. */
    fun task(title: String, total: Int): String {
        val extra = total - 1
        return if (extra > 0) "Delete \"$title\" and ${plural(extra, "subtask")}?" else "Delete \"$title\"?"
    }

    fun entry(title: String) = "Delete \"$title\"?"

    fun habit(title: String, logs: Int) =
        if (logs > 0) "Delete habit \"$title\" and its ${plural(logs, "log")}?" else "Delete habit \"$title\"?"
}
