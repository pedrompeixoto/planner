// Your recipes, in a lane per meal, by name. The meal plan picks from them at random.

import { MEAL_SLOTS, uuidv7, type Recipe } from '@planner/shared'
import { createEffect, createMemo, createSignal, For, on, Show } from 'solid-js'
import { store } from '../core/app'
import { today } from '../core/clock'
import { setting } from '../core/settings'
import { InlineEdit } from '../ui/InlineEdit'
import { useScreenKeys, type ListApi } from '../ui/list'
import { SLOT_LABEL } from '../ui/MealPanel'
import { commitRecipes } from '../ui/meal-actions'
import { RowMenu } from '../ui/RowMenu'
import { askConfirm, editor, flash, setDetails, setEditor } from '../ui/state'

const ADD_KEY = 'recipe:new'

/** A recipe that suits several meals has a row under each. */
interface Row {
  key: string
  r: Recipe
}

export function Recipes() {
  const all = createMemo(() => store.live('recipe').sort((a, b) => a.title.localeCompare(b.title)))
  const groups = createMemo(() =>
    [...MEAL_SLOTS, null]
      .map((slot) => ({
        name: slot ? SLOT_LABEL[slot] : 'No meal: never picked',
        rows: all()
          .filter((r) => (slot ? r.slots.includes(slot) : !r.slots.length))
          .map((r): Row => ({ key: `${slot}:${r.id}`, r })),
      }))
      .filter((g) => g.rows.length),
  )
  const rows = createMemo(() => groups().flatMap((g) => g.rows))
  /** a row's key, or a new recipe's id */
  const [cursorId, setCursorId] = createSignal<string | null>(null)
  const cursor = createMemo(() => Math.max(0, rows().findIndex((x) => x.key === cursorId() || x.r.id === cursorId())))
  const cur = (): Row | undefined => rows()[cursor()]
  /** how often each recipe is planned from today on */
  const planned = createMemo(() => {
    const n = new Map<string, number>()
    for (const m of store.live('meal')) if (m.recipeId && m.date >= today()) n.set(m.recipeId, (n.get(m.recipeId) ?? 0) + 1)
    return n
  })

  const open = (r: Recipe) => setDetails({ kind: 'recipe', id: r.id })
  function openAdd() {
    setEditor({
      key: ADD_KEY,
      text: '',
      caret: 'end',
      placeholder: 'Recipe name — then its ingredients',
      save: (t) => {
        const title = t.trim()
        if (!title) return
        const id = uuidv7()
        commitRecipes(
          [{ type: 'recipe', id, deleted: false, title, slots: ['lunch', 'dinner'], ingredients: '', steps: '', createdAt: Date.now() }],
          'add recipe',
        )
        setCursorId(id)
        setDetails({ kind: 'recipe', id })
      },
    })
  }
  async function remove(picked: Row[]) {
    const rs = [...new Set(picked.map((x) => x.r))]
    if (!rs.length) return
    const what = rs.length === 1 ? `"${rs[0]!.title}"` : `${rs.length} recipes`
    const n = rs.reduce((a, r) => a + (planned().get(r.id) ?? 0), 0)
    const text = `Delete ${what}${n ? ` and empty ${n} planned ${n === 1 ? 'meal' : 'meals'}` : ''}?`
    if (setting('confirmDelete') && !(await askConfirm(text))) return
    commitRecipes(rs.map((r) => ({ ...r, deleted: true })), 'delete recipe')
    flash(`Deleted ${what} (u to undo)`)
  }
  const edit = ({ key, r }: Row, caret: 'start' | 'end' | 'all') =>
    setEditor({
      key,
      text: r.title,
      caret,
      save: (t) => t.trim() && t.trim() !== r.title && commitRecipes([{ ...r, title: t.trim() }], 'rename'),
    })

  const api: ListApi = {
    len: () => rows().length,
    cursor,
    setCursor: (i) => rows()[i] && setCursorId(rows()[i]!.key),
    titleAt: (i) => rows()[i]?.r.title ?? '',
    openBelow: openAdd,
    openAbove: openAdd,
    edit: (caret) => cur() && edit(cur()!, caret),
    details: () => cur() && open(cur()!.r),
    remove: (count) => void remove(rows().slice(cursor(), cursor() + count)),
  }
  /** To the lane `by` away, on the same row or its last one. */
  const moveLane = (by: number) => {
    const from = groups().findIndex((g) => g.rows.some((x) => x.key === cur()?.key))
    if (from < 0) return
    const row = groups()[from]!.rows.findIndex((x) => x.key === cur()!.key)
    const to = groups()[Math.max(0, Math.min(groups().length - 1, from + by))]!.rows
    setCursorId(to[Math.min(row, to.length - 1)]!.key)
  }
  useScreenKeys('recipes', api, [
    { keys: 'h', desc: 'Previous lane', group: 'Recipes', run: (c) => moveLane(-(c ?? 1)) },
    { keys: 'l', desc: 'Next lane', group: 'Recipes', run: (c) => moveLane(c ?? 1) },
    { keys: '<Left>', desc: 'Previous lane', run: (c) => moveLane(-(c ?? 1)) },
    { keys: '<Right>', desc: 'Next lane', run: (c) => moveLane(c ?? 1) },
  ])

  let root!: HTMLDivElement
  createEffect(on(cursor, () => root?.querySelector('.recipe-row.cursor')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })))

  return (
    <div class="today-col shop recipes" ref={root}>
      <header class="screen-head">
        <h1>Recipes</h1>
        <Show when={rows().length}>
          <span class="muted">{all().length}</span>
        </Show>
      </header>
      <Show
        when={editor()?.key === ADD_KEY}
        fallback={
          <button class="add-row" onClick={openAdd}>
            + Add recipe <kbd>o</kbd>
          </button>
        }
      >
        <div class="irow shop-add">
          <InlineEdit editor={editor()!} />
        </div>
      </Show>
      <Show when={!rows().length && editor()?.key !== ADD_KEY}>
        <div class="empty">
          No recipes yet. <kbd>o</kbd> adds one. The meal plan picks from them at random, at most 3 times each in two weeks: 5 breakfast recipes
          and 10 for lunch and dinner fill a whole plan.
        </div>
      </Show>
      <div class="recipe-lanes">
        <For each={groups()}>
          {(g) => (
            <div class="recipe-lane">
              <h3 class="section">{g.name}</h3>
              <For each={g.rows}>
                {({ key, r }) => (
                  <div class="irow srow recipe-row" classList={{ cursor: cur()?.key === key }} onClick={() => setCursorId(key)} onDblClick={() => open(r)}>
                    <Show when={editor()?.key === key} fallback={<span class="title">{r.title}</span>}>
                      <InlineEdit editor={editor()!} />
                    </Show>
                    <span class="shop-qty">
                      {!r.ingredients ? 'no ingredients' : planned().get(r.id) ? `planned ${planned().get(r.id)}×` : ''}
                    </span>
                    <RowMenu
                      items={[
                        { label: 'Open', hint: 'Enter', run: () => open(r) },
                        { label: 'Delete', hint: 'dd', danger: true, run: () => void remove([{ key, r }]) },
                      ]}
                      onOpen={() => setCursorId(key)}
                    />
                  </div>
                )}
              </For>
            </div>
          )}
        </For>
      </div>
    </div>
  )
}
