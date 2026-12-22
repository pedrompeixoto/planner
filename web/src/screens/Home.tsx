// What's at home: leftovers until you say they're finished, and ingredients in stock. Buying one puts it
// here, ticking a meal as cooked takes it out.

import { homeView, leftoversAtHome, setPack, setStock, shopAisles, type PlannedMeal, type ShopItem } from '@planner/shared'
import { createMemo, createSignal, For, Show } from 'solid-js'
import { store } from '../core/app'
import { InlineEdit } from '../ui/InlineEdit'
import { useScreenKeys, type ListApi } from '../ui/list'
import { formatShortDate } from '../ui/format'
import { finish, finishDrafts, mealPlan, needs, typeDoses } from '../ui/meal-actions'
import { RowMenu } from '../ui/RowMenu'
import { addHomeText, separateMenu } from '../ui/shop-actions'
import { askText, editor, flash, setDetails, setEditor } from '../ui/state'

const ADD_KEY = 'home:new'

/** A row: leftovers first, then ingredients. */
interface Row {
  id: string
  title: string
  left?: PlannedMeal
  item?: ShopItem
}

export function Home() {
  const left = createMemo(() => leftoversAtHome(mealPlan()))
  const aisles = createMemo(() => homeView(store.map('shopItem').values()))
  const rows = createMemo<Row[]>(() => [
    ...left().map((p) => ({ id: p.meal.id, title: p.title, left: p })),
    ...aisles().flatMap((a) => a.items.map((it) => ({ id: it.id, title: it.title, item: it }))),
  ])
  const wanted = createMemo(needs)
  const [cursorId, setCursorId] = createSignal<string | null>(null)
  const cursor = createMemo(() => Math.max(0, rows().findIndex((r) => r.id === cursorId())))
  const cur = (): Row | undefined => rows()[cursor()]
  const item = () => cur()?.item
  const open = (p: PlannedMeal) => setDetails({ kind: 'leftovers', id: p.meal.id })
  const doses = async (p: PlannedMeal) => {
    const v = await askText(`${p.title}, doses cooked:`, String(p.doses))
    if (v !== null) typeDoses(p.meal.id, v)
  }

  function openAdd() {
    setEditor({
      key: ADD_KEY,
      text: '',
      caret: 'end',
      again: true,
      placeholder: 'What you have — try 1 kg rice, or just salt',
      save: (t) => {
        const id = addHomeText(t)
        if (id) setCursorId(id)
      },
    })
  }
  async function ask(it: ShopItem, label: string, was: string, change: (x: ShopItem, v: string) => ReturnType<typeof setStock>) {
    const v = await askText(label, was)
    const x = store.peek('shopItem', it.id)
    if (v !== null && x && v.trim() !== was) store.commit([change(x, v.trim())], 'at home')
  }
  const amount = (it: ShopItem) => void ask(it, `${it.title}, left at home (empty = some):`, it.stock ?? '', setStock)
  const pack = (it: ShopItem) => void ask(it, 'Sold in packs of (e.g. 1 kg, or 6):', it.pack ?? '', setPack)
  const aisle = (it: ShopItem) =>
    void ask(it, `Aisle (${shopAisles(store.map('shopItem').values()).join(', ') || 'e.g. Dairy'}):`, it.aisle, (x, v) => ({ ...x, aisle: v }))
  /** Finished, gone bad or thrown away. */
  function gone(rs: Row[]) {
    if (!rs.length) return
    const i = cursor()
    const its = rs.flatMap((r) => r.item ?? [])
    const ids = rs.flatMap((r) => (r.left ? r.id : []))
    if (!its.length) finish(ids)
    else store.commit([...finishDrafts(ids), ...its.map((it) => setStock(it, null))], 'gone')
    if (rows().length) setCursorId(rows()[Math.min(i, rows().length - 1)]!.id)
    if (!its.length) return
    const back = its.filter((it) => wanted().has(it.id)).length
    flash(`${rs.length === 1 ? rs[0]!.title : `${rs.length} things`} gone${back ? ', back on the shopping list' : ''} (u to undo)`)
  }

  const api: ListApi = {
    len: () => rows().length,
    cursor,
    setCursor: (i) => rows()[i] && setCursorId(rows()[i]!.id),
    titleAt: (i) => rows()[i]?.title ?? '',
    openBelow: openAdd,
    openAbove: openAdd,
    details: () => (cur()?.left ? open(cur()!.left!) : item() && amount(item()!)),
    remove: (count) => gone(rows().slice(cursor(), cursor() + count)),
  }
  useScreenKeys('home', api, [
    { keys: 'q', desc: 'Set the amount left (leftovers: doses cooked)', group: 'At home', run: () => (cur()?.left ? void doses(cur()!.left!) : item() && amount(item()!)) },
    { keys: 'p', desc: 'Set pack size', group: 'At home', run: () => item() && pack(item()!) },
    { keys: '#', desc: 'Set aisle', group: 'At home', run: () => item() && aisle(item()!) },
  ])

  return (
    <div class="today-col shop">
      <header class="screen-head">
        <h1>At home</h1>
        <span class="muted">{rows().length || ''}</span>
      </header>
      <Show
        when={editor()?.key === ADD_KEY}
        fallback={
          <button class="add-row" onClick={openAdd}>
            + Add what you have <kbd>o</kbd>
          </button>
        }
      >
        <div class="irow shop-add">
          <InlineEdit editor={editor()!} />
        </div>
      </Show>
      <Show when={!rows().length && editor()?.key !== ADD_KEY}>
        <div class="empty">
          Nothing here yet. Ingredients you buy land here when you clear the cart, and ticking a meal as cooked takes them out. The shopping list
          only asks for what's missing.
        </div>
      </Show>
      <Show when={left().length}>
        <h3 class="section">Leftovers</h3>
        <For each={left()}>
          {(p) => (
            <div
              class="irow srow left-row"
              classList={{ cursor: cur()?.id === p.meal.id }}
              onClick={() => {
                setCursorId(p.meal.id)
                open(p)
              }}
            >
              <span class="title">{p.title}</span>
              <span class="shop-qty">
                <span class="shop-need">
                  cooked {formatShortDate(p.meal.date)}
                  {p.again.length ? ` · in ${p.again.length} ${p.again.length === 1 ? 'meal' : 'meals'}` : ''}
                </span>
                {p.doses} doses
              </span>
              <RowMenu
                items={[
                  { label: 'Add to a meal…', hint: '⏎', run: () => open(p) },
                  { label: 'Doses cooked…', hint: 'q', run: () => void doses(p) },
                  { label: 'Finished', hint: 'dd', danger: true, run: () => finish([p.meal.id]) },
                ]}
                onOpen={() => setCursorId(p.meal.id)}
              />
            </div>
          )}
        </For>
      </Show>
      <For each={aisles()}>
        {(a) => (
          <>
            <h3 class="section">{a.name || 'Other'}</h3>
            <For each={a.items}>
              {(it) => (
                <div class="irow srow" classList={{ cursor: cur()?.id === it.id }} onClick={() => setCursorId(it.id)} onDblClick={() => amount(it)}>
                  <span class="title">{it.title}</span>
                  <span class="shop-qty">
                    <Show when={wanted().get(it.id)?.quantity}>{(q) => <span class="shop-need">meals need {q()}</span>}</Show>
                    {it.stock || 'some'}
                  </span>
                  <RowMenu
                    items={[
                      { label: 'Amount left…', hint: 'q', run: () => amount(it) },
                      { label: 'Pack size…', hint: 'p', run: () => pack(it) },
                      { label: 'Aisle…', hint: '#', run: () => aisle(it) },
                      ...separateMenu(it.id),
                      { label: 'Gone', hint: 'dd', danger: true, run: () => gone([{ id: it.id, title: it.title, item: it }]) },
                    ]}
                    onOpen={() => setCursorId(it.id)}
                  />
                </div>
              )}
            </For>
          </>
        )}
      </For>
    </div>
  )
}
