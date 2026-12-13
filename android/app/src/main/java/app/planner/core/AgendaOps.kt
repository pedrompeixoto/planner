package app.planner.core

// Port of web/src/domain/agenda-ops.ts: edits with this / following / all scopes.

enum class Scope { THIS, FOLLOWING, ALL }

data class Patch(
    val date: String? = null,
    /** set → change time; Pair(null, null) makes it a day task */
    val time: Pair<String?, String?>? = null,
    val title: String? = null,
    val notes: String? = null,
)

interface OpsCtx {
    fun occurrencesOf(seriesId: String): List<Occurrence>
    fun remindersOf(itemId: String): List<Reminder>
    fun newId(): String
}

object AgendaOps {
    fun scopeAllowed(i: Instance, p: Patch, scope: Scope): Boolean {
        if (scope != Scope.THIS || p.time == null) return true
        return (p.time.first == null) == (i.item.start == null)
    }

    private fun blank(series: AgendaItem, originalDate: String) =
        Occurrence(id = occurrenceId(series.id, originalDate), seriesId = series.id, originalDate = originalDate)

    private fun occDraft(ctx: OpsCtx, inst: Instance): Occurrence =
        ctx.occurrencesOf(inst.item.id).find { it.originalDate == inst.originalDate }?.copy(deleted = false)
            ?: blank(inst.item, inst.originalDate!!)

    private fun apply(item: AgendaItem, p: Patch): AgendaItem {
        var out = item
        if (p.title != null) out = out.copy(title = p.title)
        if (p.notes != null) out = out.copy(notes = p.notes)
        if (p.time != null) out = out.copy(start = p.time.first, end = if (p.time.first == null) null else p.time.second)
        if (p.date != null) out = out.copy(date = p.date)
        return out
    }

    private fun shiftWeekdays(r: Repeat, delta: Long): Repeat {
        if (r.freq != "weekly" || delta % 7 == 0L) return r
        return r.copy(weekdays = r.weekdays.map { (Math.floorMod(it - 1 + delta, 7L) + 1).toInt() }.sorted())
    }

    private fun clearOverrides(o: Occurrence, p: Patch): Occurrence {
        var out = o
        if (p.title != null) out = out.copy(title = null)
        if (p.notes != null) out = out.copy(notes = null)
        if (p.time != null) out = out.copy(start = null, end = null)
        if (p.date != null) out = out.copy(date = null)
        return out
    }

    private fun isEmpty(o: Occurrence) = !o.cancelled && !o.done && o.date == null && o.start == null && o.title == null && o.notes == null

    fun edit(ctx: OpsCtx, inst: Instance, patch: Patch, scopeIn: Scope = Scope.THIS): List<Rec> {
        val series = inst.item
        if (!inst.isOccurrence) return listOf(apply(series, patch))
        val scope = if (scopeIn == Scope.FOLLOWING && inst.originalDate == series.date) Scope.ALL else scopeIn
        val delta = if (patch.date != null) Dates.diffDays(patch.date, inst.date) else 0L

        if (scope == Scope.THIS) {
            var o = occDraft(ctx, inst)
            val orig = inst.originalDate!!
            if (patch.title != null) o = o.copy(title = if (patch.title == series.title) null else patch.title)
            if (patch.notes != null) o = o.copy(notes = if (patch.notes == series.notes) null else patch.notes)
            if (patch.time != null) {
                val same = patch.time.first == series.start && patch.time.second == series.end
                o = o.copy(start = if (same) null else patch.time.first, end = if (same) null else patch.time.second)
            }
            if (patch.date != null) o = o.copy(date = if (patch.date == orig) null else patch.date)
            return listOf(o)
        }

        val out = ArrayList<Rec>()
        val own = ctx.occurrencesOf(series.id).find { it.originalDate == inst.originalDate }
        val body = patch.copy(date = null)
        if (scope == Scope.ALL) {
            var s = apply(series, body)
            if (delta != 0L && s.repeat != null) s = s.copy(date = Dates.addDays(series.date, delta), repeat = shiftWeekdays(s.repeat!!, delta))
            out.add(s)
            if (own != null) out.add(clearOverrides(own, patch))
            return out
        }

        val orig = inst.originalDate!!
        val r = series.repeat!!
        val before = if (r.count != null) Recurrence.expand(series.date, r, series.date, Dates.addDays(orig, -1)).size else 0
        out.add(series.copy(repeat = r.copy(until = Dates.addDays(orig, -1), count = null)))
        val id = ctx.newId()
        val next = apply(series, body).copy(
            id = id,
            date = Dates.addDays(orig, delta),
            repeat = shiftWeekdays(r.copy(count = r.count?.let { maxOf(1, it - before) }), delta),
            done = false, completedOn = null,
        )
        out.add(next)
        for (o in ctx.occurrencesOf(series.id)) {
            if (o.originalDate < orig) continue
            out.add(o.copy(deleted = true))
            val newOrig = Dates.addDays(o.originalDate, delta)
            val moved = o.copy(
                id = occurrenceId(id, newOrig), seriesId = id, originalDate = newOrig,
                date = o.date?.let { Dates.addDays(it, delta) },
            )
            val fixed = if (o.originalDate == orig) clearOverrides(moved, patch) else moved
            if (!isEmpty(fixed)) out.add(fixed)
        }
        for (rem in ctx.remindersOf(series.id)) out.add(rem.copy(id = ctx.newId(), itemId = id))
        return out
    }

    fun delete(ctx: OpsCtx, inst: Instance, scopeIn: Scope = Scope.THIS): List<Rec> {
        val series = inst.item
        val dropReminders = { id: String -> ctx.remindersOf(id).map { it.copy(deleted = true) } }
        if (!inst.isOccurrence) return listOf(series.copy(deleted = true)) + dropReminders(series.id)
        val scope = if (scopeIn == Scope.FOLLOWING && inst.originalDate == series.date) Scope.ALL else scopeIn
        return when (scope) {
            Scope.THIS -> listOf(occDraft(ctx, inst).copy(cancelled = true))
            Scope.ALL -> listOf(series.copy(deleted = true)) +
                ctx.occurrencesOf(series.id).map { it.copy(deleted = true) } + dropReminders(series.id)
            Scope.FOLLOWING -> {
                val orig = inst.originalDate!!
                listOf(series.copy(repeat = series.repeat!!.copy(until = Dates.addDays(orig, -1), count = null))) +
                    ctx.occurrencesOf(series.id).filter { it.originalDate >= orig }.map { it.copy(deleted = true) }
            }
        }
    }

    fun toggle(ctx: OpsCtx, inst: Instance, today: String): List<Rec> {
        val done = !inst.done
        val completedOn = if (done) today else null
        if (!inst.isOccurrence) return listOf(inst.item.copy(done = done, completedOn = completedOn))
        return listOf(occDraft(ctx, inst).copy(done = done, completedOn = completedOn))
    }
}
