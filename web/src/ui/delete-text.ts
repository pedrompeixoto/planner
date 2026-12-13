// Wording of the delete confirmations (plans/android-search-and-delete-confirm.md).

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** `rows`: the selected rows; `total`: tasks removed, subtasks included. */
export function deleteTasksText(rows: readonly { title: string }[], total: number): string {
  const extra = total - rows.length
  if (rows.length === 1) {
    const t = `Delete "${rows[0]!.title}"`
    return extra > 0 ? `${t} and ${plural(extra, 'subtask')}?` : `${t}?`
  }
  return extra > 0 ? `Delete ${rows.length} tasks (+${plural(extra, 'subtask')})?` : `Delete ${rows.length} tasks?`
}

export function deleteEntriesText(titles: readonly string[]): string {
  return titles.length === 1 ? `Delete "${titles[0]}"?` : `Delete ${titles.length} entries?`
}

export function deleteHabitText(title: string, logs: number): string {
  return logs > 0 ? `Delete habit "${title}" and its ${plural(logs, 'log')}?` : `Delete habit "${title}"?`
}

export const deleteRepeatingLabel = (title: string) => `Delete repeating "${title}":`
