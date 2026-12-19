package app.planner.core

import org.junit.Assert.assertEquals
import org.junit.Test

/** Same cases as web/test/quickadd.test.ts "describeQuickAdd" */
class QuickAddDescribeTest {
    private fun d(s: String) = QuickAdd.describe(s, "2026-12-14")

    @Test fun plainTitle() {
        assertEquals(QuickAdd.Description(emptyList(), emptyList()), d("Call mum"))
    }

    @Test fun parts() {
        assertEquals(listOf("🕘 09:30–10:30", "🔔 10 min before", "↻ every Mon, Wed", "rolls over"), d("9:30-10:30 Call @-10 *mon,wed !r").parts)
        assertEquals(listOf("🕘 14:00–15:00", "🔔 at start"), d("14:00 Dentist @0").parts)
        assertEquals(listOf("🔔 at 09:30", "↻ monthly", "doesn't roll over"), d("Pay rent @9:30 *monthly !nr").parts)
        assertEquals(listOf("🔔 1 h before", "↻ weekdays"), d("Standup *weekdays @-60").parts)
        assertEquals(listOf("↻ every 2 weeks on Thu"), d("Swim *2w thu").parts)
        assertEquals(listOf("↻ every day"), d("Stretch *daily").parts)
        assertEquals("every day ×10", QuickAdd.describeRepeat(QuickAdd.parseRepeat("daily x10", "2026-12-14")!!))
        assertEquals("monthly (same weekday) until 2027-06-30", QuickAdd.describeRepeat(QuickAdd.parseRepeat("monthly nth until 2027-06-30", "2026-12-14")!!))
    }

    @Test fun problems() {
        assertEquals(listOf("can't read '@-1x'"), d("Call @-1x").problems)
        assertEquals(listOf("can't read '*someday'"), d("Gym *someday").problems)
        assertEquals(listOf("can't read '!x'"), d("Gym !x").problems)
    }
}
