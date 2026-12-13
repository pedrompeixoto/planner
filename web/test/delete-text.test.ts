import { describe, expect, it } from 'vitest'
import { deleteEntriesText, deleteHabitText, deleteRepeatingLabel, deleteTasksText } from '../src/ui/delete-text'

describe('delete prompts', () => {
  it('one task', () => expect(deleteTasksText([{ title: 'Pick tiles' }], 1)).toBe('Delete "Pick tiles"?'))
  it('a task with subtasks', () => {
    expect(deleteTasksText([{ title: 'Home renovation' }], 4)).toBe('Delete "Home renovation" and 3 subtasks?')
    expect(deleteTasksText([{ title: 'Trip' }], 2)).toBe('Delete "Trip" and 1 subtask?')
  })
  it('counted rows', () => {
    const rows = ['a', 'b', 'c', 'd', 'e'].map((title) => ({ title }))
    expect(deleteTasksText(rows, 7)).toBe('Delete 5 tasks (+2 subtasks)?')
    expect(deleteTasksText(rows, 5)).toBe('Delete 5 tasks?')
  })
  it('agenda entries', () => {
    expect(deleteEntriesText(['Dentist'])).toBe('Delete "Dentist"?')
    expect(deleteEntriesText(['Dentist', 'Gym'])).toBe('Delete 2 entries?')
    expect(deleteRepeatingLabel('Standup')).toBe('Delete repeating "Standup":')
  })
  it('habits', () => {
    expect(deleteHabitText('Gym', 42)).toBe('Delete habit "Gym" and its 42 logs?')
    expect(deleteHabitText('Gym', 1)).toBe('Delete habit "Gym" and its 1 log?')
    expect(deleteHabitText('Gym', 0)).toBe('Delete habit "Gym"?')
  })
})
