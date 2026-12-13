package app.planner.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Test

/** Same cases as shared/test/recurrence.test.ts: spec/recurrence-cases.json. */
class RecurrenceCasesTest {
    @Serializable
    data class Case(val name: String, val start: String, val repeat: Repeat, val from: String, val to: String, val expected: List<String>)

    @Serializable
    data class Cases(val cases: List<Case>)

    @Test
    fun allSharedCases() {
        val text = javaClass.classLoader!!.getResource("recurrence-cases.json")!!.readText()
        val cases = Json { ignoreUnknownKeys = true }.decodeFromString(Cases.serializer(), text).cases
        assert(cases.size >= 20)
        for (c in cases) assertEquals(c.name, c.expected, Recurrence.expand(c.start, c.repeat, c.from, c.to))
    }

    @Test
    fun farRangeIsFast() {
        val t = System.nanoTime()
        assertEquals(31, Recurrence.expand("2000-01-01", Repeat("daily"), "2099-01-01", "2099-01-31").size)
        assert((System.nanoTime() - t) / 1_000_000 < 200)
    }
}
