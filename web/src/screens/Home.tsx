// What's at home: ingredients in stock. Buying one puts it here, ticking a meal as cooked takes it out.

import { homeView, setPack, setStock, shopAisles, type ShopItem } from '@planner/shared'
import { createMemo, createSignal, For, Show } from 'solid-js'
import { store } from '../core/app'
import { InlineEdit } from '../ui/InlineEdit'
import { useScreenKeys, type ListApi } from '../ui/list'
import { needs } from '../ui/meal-actions'
import { RowMenu } from '../ui/RowMenu'
import { addHomeText } from '../ui/shop-actions'
import { askText, editor, flash, setEditor } from '../ui/state'

const ADD_KEY = 'home:new'

export function Home() {
  const aisles = createMemo(() => homeView(store.map('shopItem').values()))
  const rows = createMemo(() => aisles().flatMap((a) => a.items))
  const wanted = createMemo(needs)
  const [cursorId, setCursorId] = createSignal<string | null>(null)
  const cursor = createMemo(() => Math.max(0, rows().findIndex((r) => r.id === cursorId())))
  const cur = (): ShopItem | undefined => rows()[cursor()]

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
  function gone(its: ShopItem[]) {
    if (!its.length) return
    const i = cursor()
    store.commit(its.map((it) => setStock(it, null)), 'gone')
    if (rows().length) setCursorId(rows()[Math.min(i, rows().length - 1)]!.id)
    const back = its.filter((it) => wanted().has(it.id)).length
    flash(`${its.length === 1 ? its[0]!.title : `${its.length} things`} gone${back ? ', back on the shopping list' : ''} (u to undo)`)
  }

  const api: ListApi = {
    len: () => rows().length,
    cursor,
    setCursor: (i) => rows()[i] && setCursorId(rows()[i]!.id),
    titleAt: (i) => rows()[i]?.title ?? '',
    openBelow: openAdd,
    openAbove: openAdd,
    details: () => cur() && amount(cur()!),
    remove: (count) => gone(rows().slice(cursor(), cursor() + count)),
  }
  useScreenKeys('home', api, [
    { keys: 'q', desc: 'Set the amount left', group: 'At home', run: () => cur() && amount(cur()!) },
    { keys: 'p', desc: 'Set pack size', group: 'At home', run: () => cur() && pack(cur()!) },
    { keys: '#', desc: 'Set aisle', group: 'At home', run: () => cur() && aisle(cur()!) },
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
                      { label: 'Gone', hint: 'dd', danger: true, run: () => gone([it]) },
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
