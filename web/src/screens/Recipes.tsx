// Your recipes, by name. The meal plan picks from them at random.

import { uuidv7, type Recipe } from '@planner/shared'
import { createMemo, createSignal, For, Show } from 'solid-js'
import { store } from '../core/app'
import { today } from '../core/clock'
import { setting } from '../core/settings'
import { InlineEdit } from '../ui/InlineEdit'
import { useScreenKeys, type ListApi } from '../ui/list'
import { slotNames } from '../ui/MealPanel'
import { commitRecipes } from '../ui/meal-actions'
import { RowMenu } from '../ui/RowMenu'
import { askConfirm, editor, flash, setDetails, setEditor } from '../ui/state'

const ADD_KEY = 'recipe:new'

export function Recipes() {
  const rows = createMemo(() => store.live('recipe').sort((a, b) => a.title.localeCompare(b.title)))
  const [cursorId, setCursorId] = createSignal<string | null>(null)
  const cursor = createMemo(() => Math.max(0, rows().findIndex((r) => r.id === cursorId())))
  const cur = (): Recipe | undefined => rows()[cursor()]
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
  async function remove(rs: Recipe[]) {
    if (!rs.length) return
    const what = rs.length === 1 ? `"${rs[0]!.title}"` : `${rs.length} recipes`
    const n = rs.reduce((a, r) => a + (planned().get(r.id) ?? 0), 0)
    const text = `Delete ${what}${n ? ` and empty ${n} planned ${n === 1 ? 'meal' : 'meals'}` : ''}?`
    if (setting('confirmDelete') && !(await askConfirm(text))) return
    commitRecipes(rs.map((r) => ({ ...r, deleted: true })), 'delete recipe')
    flash(`Deleted ${what} (u to undo)`)
  }
  const edit = (r: Recipe, caret: 'start' | 'end' | 'all') =>
    setEditor({
      key: r.id,
      text: r.title,
      caret,
      save: (t) => t.trim() && t.trim() !== r.title && commitRecipes([{ ...r, title: t.trim() }], 'rename'),
    })

  const api: ListApi = {
    len: () => rows().length,
    cursor,
    setCursor: (i) => rows()[i] && setCursorId(rows()[i]!.id),
    titleAt: (i) => rows()[i]?.title ?? '',
    openBelow: openAdd,
    openAbove: openAdd,
    edit: (caret) => cur() && edit(cur()!, caret),
    details: () => cur() && open(cur()!),
    remove: (count) => void remove(rows().slice(cursor(), cursor() + count)),
  }
  useScreenKeys('recipes', api)

  return (
    <div class="today-col shop">
      <header class="screen-head">
        <h1>Recipes</h1>
        <Show when={rows().length}>
          <span class="muted">{rows().length}</span>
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
      <For each={rows()}>
        {(r) => (
          <div class="irow srow recipe-row" classList={{ cursor: cur()?.id === r.id }} onClick={() => setCursorId(r.id)} onDblClick={() => open(r)}>
            <Show when={editor()?.key === r.id} fallback={<span class="title">{r.title}</span>}>
              <InlineEdit editor={editor()!} />
            </Show>
            <span class="shop-note">{slotNames(r.slots) || 'no meal: never picked'}</span>
            <span class="shop-qty">
              {!r.ingredients ? 'no ingredients' : planned().get(r.id) ? `planned ${planned().get(r.id)}×` : ''}
            </span>
            <RowMenu
              items={[
                { label: 'Open', hint: 'Enter', run: () => open(r) },
                { label: 'Delete', hint: 'dd', danger: true, run: () => void remove([r]) },
              ]}
              onOpen={() => setCursorId(r.id)}
            />
          </div>
        )}
      </For>
    </div>
  )
}
