package app.planner.core

import org.junit.Assert.assertEquals
import org.junit.Test

class DeleteTextTest {
    @Test fun wording() {
        assertEquals("Delete \"Pick tiles\"?", DeleteText.task("Pick tiles", 1))
        assertEquals("Delete \"Home renovation\" and 3 subtasks?", DeleteText.task("Home renovation", 4))
        assertEquals("Delete \"Trip\" and 1 subtask?", DeleteText.task("Trip", 2))
        assertEquals("Delete \"Dentist\"?", DeleteText.entry("Dentist"))
        assertEquals("Delete habit \"Gym\" and its 42 logs?", DeleteText.habit("Gym", 42))
        assertEquals("Delete habit \"Gym\"?", DeleteText.habit("Gym", 0))
    }
}
