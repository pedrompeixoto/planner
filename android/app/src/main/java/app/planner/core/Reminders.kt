package app.planner.core

import java.time.ZoneId
import kotlin.math.max

data class FireTime(val reminderId: String, val fireAt: Long, val instance: Instance)

object Reminders {
    fun fireMinute(r: Reminder, inst: Instance): Int? {
        if (r.offsetMinutes != null && inst.start != null) return Dates.toMinutes(inst.start) - r.offsetMinutes
        if (r.atTime != null) return Dates.toMinutes(r.atTime)
        return null
    }

    /** Fire times of one reminder within (fromMs, toMs]. Port of shared/src/reminders.ts. */
    fun fireTimes(
        r: Reminder, item: AgendaItem?, occs: List<Occurrence>?,
        fromDate: String, toDate: String, fromMs: Long, toMs: Long, zone: ZoneId,
    ): List<FireTime> {
        if (r.deleted || item == null || item.deleted) return emptyList()
        val pad = (max(0, r.offsetMinutes ?: 0) + 1439) / 1440
        val from = Dates.addDays(fromDate, -1)
        val to = Dates.addDays(toDate, 1L + pad)
        val insts = if (item.repeat != null) Agenda.seriesInstances(item, occs, from, to)
        else if (item.date in from..to) listOf(Agenda.single(item)) else emptyList()
        val out = ArrayList<FireTime>()
        for (inst in insts) {
            if (inst.done || inst.cancelled) continue
            val minute = fireMinute(r, inst) ?: continue
            val shift = Math.floorDiv(minute, 1440)
            val m = minute - shift * 1440
            val fireAt = Dates.zonedToEpoch(Dates.addDays(inst.date, shift.toLong()), Dates.fromMinutes(m), zone)
            if (fireAt in (fromMs + 1)..toMs) out.add(FireTime(r.id, fireAt, inst))
        }
        return out.sortedBy { it.fireAt }
    }
}
