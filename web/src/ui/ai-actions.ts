// Tidying the shopping list with the AI in the sync worker (plans/organize-by-aisle.md). It only runs when
// asked to, in the background; the answer is applied as one undo step.

import { aisleWrites, applyReview, reviewAsk, reviewLines, shopAisles, withoutAisle, type AislesRequest, type AislesResponse, type ReviewLine, type ReviewRequest, type ReviewResponse } from '@planner/shared'
import { createSignal, untrack } from 'solid-js'
import { store, sync } from '../core/app'
import { serverUrl, syncToken } from '../core/local'
import { needs, needsOf } from './meal-actions'
import { details, editor, flash, line, screen, setDetails } from './state'

const TIMEOUT = 90_000

/** What's being asked, for the buttons. */
const [asking, setAsking] = createSignal<'aisles' | 'review' | null>(null)
/** Suggestions waiting to be looked at. */
const [suggestions, setSuggestions] = createSignal<ReviewLine[]>([])
export { asking, suggestions }

const WHY: Record<number, string> = {
  401: "The sync token isn't right: check :settings",
  404: 'The sync worker needs updating first: deploy it again',
  429: "Today's free AI limit is used up: try again tomorrow",
  503: 'The sync worker needs updating first: deploy it again',
}

/** Asks the worker; null if it can't (said in the status line). */
async function ask<T>(kind: 'aisles' | 'review', body: AislesRequest | ReviewRequest): Promise<T | null> {
  if (asking()) return null
  if (!sync.configured()) {
    flash('Set up sync first: the AI runs in your sync worker (:settings)', true)
    return null
  }
  setAsking(kind)
  try {
    const res = await fetch(serverUrl().replace(/\/+$/, '') + '/' + kind, {
      method: 'POST',
      headers: { Authorization: `Bearer ${syncToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT),
    })
    if (res.ok) return (await res.json()) as T
    flash(WHY[res.status] ?? "The AI didn't answer: try again", true)
  } catch (e) {
    const slow = e instanceof DOMException && e.name === 'TimeoutError'
    flash(slow ? 'The AI took too long: try again' : navigator.onLine ? "Can't reach the sync worker" : "You're offline: the AI needs a connection", true)
  } finally {
    setAsking(null)
  }
  return null
}

const items = () => untrack(() => store.map('shopItem'))
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Picks an aisle for what has none. */
export async function organize() {
  const todo = withoutAisle(items(), untrack(needs))
  if (!todo.length) return flash('Everything on the list has an aisle')
  const res = await ask<AislesResponse>('aisles', { items: todo.map((x) => x.title), aisles: shopAisles(items().values()) })
  if (!res) return
  const drafts = aisleWrites(todo.map((x) => x.id), res.aisles, items(), untrack(needs))
  if (!drafts.length) return flash("The AI didn't know an aisle for these")
  store.commit(drafts, 'organize by aisle')
  flash(`Organized ${plural(drafts.length, 'item')} (u to undo)`)
}

/** Looks for the same thing under two names and amounts that don't add up; opens what it suggests. */
export async function review() {
  if (suggestions().length) return open()
  const question = reviewAsk(items(), untrack(needs))
  if (!question.ids.length) return flash('The list is empty')
  const res = await ask<ReviewResponse>('review', question.request)
  if (!res) return
  const lines = untrack(() => reviewLines(question, res, items(), needsOf))
  if (!lines.length) return flash('The list looks good')
  setSuggestions(lines)
  // not over something else you've started meanwhile
  if (screen() === 'shop' && !editor() && !line() && !details()) open()
  else flash(`The review is ready on Shop (5): ${plural(lines.length, 'suggestion')}`)
}
const open = () => setDetails({ kind: 'review' })

export const dropSuggestions = () => setSuggestions([])

/** Writes the suggestions that were kept. */
export function applySuggestions(lines: ReviewLine[]) {
  const { drafts, skipped } = untrack(() => applyReview(lines, items(), needsOf, Date.now()))
  if (drafts.length) store.commit(drafts, 'review list')
  const n = lines.length - skipped
  flash(`${n ? `Applied ${plural(n, 'change')} (u to undo)` : 'Nothing changed'}${skipped ? ` · ${skipped} left out: changed meanwhile` : ''}`)
}
