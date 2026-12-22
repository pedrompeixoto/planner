import {
  checkOut,
  clearCart,
  describeShopInput,
  describeSizes,
  haveAtHome,
  parseShopInput,
  parseSizes,
  removeFromShopList,
  renameShopItem,
  rowQuantity,
  setPack,
  setRowQuantity,
  shopAisles,
  shopItemId,
  suggestShopItems,
  toggleCart,
  uncheckAll,
  type ShopItem,
  type ShopRow,
} from '@planner/shared'
import { createMemo, createSignal, For, onCleanup, Show, untrack } from 'solid-js'
import { store } from '../core/app'
import { asking, organize, review, suggestions as reviewed } from '../ui/ai-actions'
import { useCommands } from '../ui/commands'
import { InlineEdit } from '../ui/InlineEdit'
import { useScreenKeys, type ListApi } from '../ui/list'
import { RowMenu, type MenuItem } from '../ui/RowMenu'
import { ingredientIds, shopList } from '../ui/meal-actions'
import { addShopText, itemNamed, separateMenu } from '../ui/shop-actions'
import { askConfirm, askText, editor, flash, setEditor, setQuickPreview } from '../ui/state'

const ADD_KEY = 'shop:new'

export function Shop() {
  const all = () => store.map('shopItem').values()
  const view = createMemo(shopList)
  /** cursor order: to buy (aisle by aisle), then the cart */
  const rows = createMemo(() => [...view().aisles.flatMap((a) => a.items), ...view().cart])
  const [cursorId, setCursorId] = createSignal<string | null>(null)
  const cursor = createMemo(() => Math.max(0, rows().findIndex((r) => r.id === cursorId())))
  const cur = (): ShopRow | undefined => rows()[cursor()]
  const [flashId, setFlashId] = createSignal<string | null>(null)
  let flashTimer: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => clearTimeout(flashTimer))

  // ---- adding ------------------------------------------------------------------------
  const [typed, setTyped] = createSignal('')
  const suggestions = createMemo(() => (editor()?.key === ADD_KEY ? suggestShopItems(all(), typed()) : []))
  const preview = (text: string) => {
    setTyped(text)
    const line = describeShopInput(text, itemNamed(parseShopInput(text).title))
    setQuickPreview(line ? { parts: [line], problems: [] } : null)
  }
  const added = (id: string | null) => {
    if (!id) return
    setCursorId(id)
    setFlashId(id)
    clearTimeout(flashTimer)
    flashTimer = setTimeout(() => setFlashId(null), 900)
  }
  /** Typed quantity / aisle carried over to a picked suggestion ("2 mi" + Milk → "2 Milk"). */
  const withSuggestion = (text: string, it: ShopItem) => {
    const p = parseShopInput(text)
    return [p.quantity, it.title, p.aisle ? '#' + p.aisle.replace(/ /g, '-') : null].filter(Boolean).join(' ')
  }
  function openAdd() {
    setTyped('')
    setEditor({
      key: ADD_KEY,
      text: '',
      caret: 'end',
      again: true,
      placeholder: 'Add to the list — try 2 milk #dairy  (Tab takes the first suggestion)',
      onInput: preview,
      complete: (t) => {
        const s = suggestions()[0]
        return s ? withSuggestion(t, s) : null
      },
      save: (t) => {
        added(addShopText(t))
        setTyped('')
        setQuickPreview(null)
      },
      cancel: () => setQuickPreview(null),
    })
  }

  // ---- item actions --------------------------------------------------------------------
  const write = (drafts: Parameters<typeof store.commit>[0], label: string) => store.commit(drafts, label)
  /** Ticked items move (into the cart / back up): the cursor stays in place, on the next item. */
  const keepCursorAt = (i: number) => {
    const rs = rows()
    if (rs.length) setCursorId(rs[Math.min(i, rs.length - 1)]!.id)
  }
  const toggle = (r: ShopRow) => {
    const i = rows().findIndex((x) => x.id === r.id)
    write([toggleCart(r.item, Date.now(), r.amount)], r.item.inCart ? 'back on the list' : 'in the cart')
    keepCursorAt(i)
  }
  /** What the planned meals miss would come straight back, so it's only taken off if it's at home already. */
  async function remove(rs: ShopRow[]) {
    if (!rs.length) return
    const i = cursor()
    const planned = rs.filter((r) => r.missing !== null)
    let have = false
    if (planned.length) {
      const one = planned[0]!
      const what = planned.length === 1 ? `${one.title}${one.missing ? ` (${one.missing})` : ''}` : `${planned.length} things`
      have = await askConfirm(`The planned meals need ${what}. Have it at home already?`)
      if (!have && planned.length === rs.length) return
    }
    write(
      rs.flatMap((r) => (r.missing === null ? [removeFromShopList(r.item)] : have ? [haveAtHome(r)] : [])),
      'remove from list',
    )
    keepCursorAt(i)
    flash(
      planned.length === 1 && rs.length === 1
        ? `${planned[0]!.title}: at home (u to undo)`
        : `Removed ${rs.length === 1 ? rs[0]!.title : `${have ? rs.length : rs.length - planned.length} items`} (u to undo)`,
    )
  }
  const forget = (r: ShopRow) => {
    if (r.missing !== null) return flash(`The planned meals need ${r.title}`, true)
    write([{ ...r.item, deleted: true }], 'forget item')
    flash(`Forgot ${r.title}: no more suggestions for it (u to undo)`)
  }
  const bought = (r: ShopRow) => write([checkOut(r.item, ingredientIds())], 'bought')
  async function setField(r: ShopRow, field: 'quantity' | 'aisle' | 'note' | 'pack') {
    const label = {
      quantity: r.item.inCart ? 'Buying:' : r.missing !== null ? 'Quantity, on top of the planned meals:' : 'Quantity:',
      aisle: `Aisle (${shopAisles(all()).join(', ') || 'e.g. Dairy'}):`,
      note: 'Note:',
      pack: 'Sold in packs of (e.g. 1 kg, or 6):',
    }[field]
    const was = field === 'quantity' ? rowQuantity(r) : (r.item[field] ?? '')
    const v = await askText(label, was)
    if (v === null || v.trim() === was) return
    const x = rows().find((y) => y.id === r.id)
    if (!x) return
    write(
      [field === 'quantity' ? setRowQuantity(x, v, Date.now()) : field === 'pack' ? setPack(x.item, v) : { ...x.item, [field]: v.trim() }],
      field,
    )
  }
  /** What a can or a piece of it is worth, so that its amounts add up. */
  async function setSizes(r: ShopRow) {
    const was = describeSizes(r.item.sizes)
    const v = await askText('Sizes (e.g. 1 = 125 g, 1 can = 400 g):', was)
    if (v === null || v.trim() === was) return
    const sizes = parseSizes(v, r.item.sizes)
    if (sizes === undefined) return flash(`Write sizes like: 1 = 125 g, 1 can = 400 g (all in g, or all in ml)`, true)
    const x = rows().find((y) => y.id === r.id)
    if (x) write([{ ...x.item, sizes }], 'sizes')
  }
  function rename(r: ShopRow, title: string) {
    if (r.missing !== null && shopItemId(title) !== r.id) return flash(`${r.title} is in a recipe: rename it there`, true)
    const drafts = renameShopItem(r.item, title, untrack(() => store.map('shopItem')))
    if (!drafts.length) return
    write(drafts, 'rename')
    setCursorId(drafts[0]!.id)
  }
  const clear = () => {
    const d = clearCart(all(), ingredientIds())
    if (!d.length) return flash('The cart is empty')
    write(d, 'clear cart')
    flash(`Cleared ${d.length} from the cart (u to undo)`)
  }
  const uncheck = () => {
    const d = uncheckAll(all())
    if (d.length) write(d, 'uncheck all')
  }

  const api: ListApi = {
    len: () => rows().length,
    cursor,
    setCursor: (i) => rows()[i] && setCursorId(rows()[i]!.id),
    titleAt: (i) => rows()[i]?.title ?? '',
    toggle: (count) => {
      const rs = rows().slice(cursor(), cursor() + count)
      if (!rs.length) return
      const i = cursor()
      write(rs.map((r) => toggleCart(r.item, Date.now(), r.amount)), 'cart')
      keepCursorAt(i)
    },
    openBelow: openAdd,
    openAbove: openAdd,
    edit: (caret) => {
      const it = cur()
      if (!it) return
      setEditor({ key: it.id, text: it.title, caret, save: (t) => rename(it, t) })
    },
    details: () => cur() && void setField(cur()!, 'note'),
    remove: (count) => void remove(rows().slice(cursor(), cursor() + count)),
  }
  useScreenKeys('shop', api, [
    { keys: '#', desc: 'Set aisle', group: 'Shop', run: () => cur() && void setField(cur()!, 'aisle') },
    { keys: 'q', desc: 'Set quantity', group: 'Shop', run: () => cur() && void setField(cur()!, 'quantity') },
    { keys: 'p', desc: 'Set pack size', group: 'Shop', run: () => cur() && void setField(cur()!, 'pack') },
    { keys: 'C', desc: 'Clear the cart (bought)', group: 'Shop', run: clear },
  ])
  useCommands({
    forget: () => cur() && forget(cur()!),
    uncheck: uncheck,
  })

  const menu = (it: ShopRow): MenuItem[] => [
    { label: it.item.inCart ? 'Back on the list' : 'In the cart', hint: 'x', run: () => toggle(it) },
    { label: 'Quantity…', hint: 'q', run: () => void setField(it, 'quantity') },
    { label: 'Aisle…', hint: '#', run: () => void setField(it, 'aisle') },
    { label: 'Note…', hint: '⏎', run: () => void setField(it, 'note') },
    { label: 'Pack size…', hint: 'p', run: () => void setField(it, 'pack') },
    { label: 'Sizes…', run: () => void setSizes(it) },
    ...separateMenu(it.id),
    ...(it.item.inCart ? [{ label: 'Bought', run: () => bought(it) }] : []),
    { label: it.missing === null ? 'Remove from list' : 'Have it at home', hint: 'dd', run: () => void remove([it]) },
    { label: 'Forget item', hint: ':forget', danger: true, run: () => forget(it) },
  ]

  const Row = (p: { it: ShopRow }) => (
    <div
      class="irow srow"
      classList={{ cursor: cur()?.id === p.it.id, done: p.it.item.inCart, flash: flashId() === p.it.id }}
      onClick={() => setCursorId(p.it.id)}
    >
      <span
        class="check round"
        classList={{ on: p.it.item.inCart }}
        onClick={(e) => {
          e.stopPropagation()
          toggle(p.it)
        }}
      />
      <Show when={editor()?.key === p.it.id} fallback={<span class="title">{p.it.title}</span>}>
        <InlineEdit editor={editor()!} />
      </Show>
      <Show when={p.it.item.note}>
        <span class="shop-note">{p.it.item.note}</span>
      </Show>
      <span class="shop-qty">
        <Show when={!p.it.item.inCart && p.it.missing && p.it.missing !== p.it.amount}>
          <span class="shop-need">need {p.it.missing}</span>
        </Show>
        {p.it.amount}
      </span>
      <RowMenu items={menu(p.it)} onOpen={() => setCursorId(p.it.id)} />
    </div>
  )

  return (
    <div class="today-col shop">
      <header class="screen-head">
        <h1>Shop</h1>
        <span class="muted">{view().toBuy ? `${view().toBuy} to buy` : 'Nothing to buy'}</span>
        <Show when={view().toBuy}>
          <button
            class="head-link"
            disabled={asking() !== null}
            onClick={() => void review()}
            title="Merge the same ingredient under two names, and make amounts add up (:review)"
          >
            {asking() === 'review' ? 'Reviewing…' : reviewed().length ? `Open review (${reviewed().length})` : 'Review list'}
          </button>
        </Show>
      </header>
      <Show
        when={editor()?.key === ADD_KEY}
        fallback={
          <button class="add-row" onClick={openAdd}>
            + Add item <kbd>o</kbd>
          </button>
        }
      >
        <div class="irow shop-add">
          <InlineEdit editor={editor()!} />
        </div>
        <Show when={suggestions().length}>
          <div class="suggestions">
            <For each={suggestions()}>
              {(s, k) => (
                <button
                  classList={{ suggestion: true, first: k() === 0 }}
                  onPointerDown={(e) => e.preventDefault() /* keep the field focused */}
                  onClick={() => {
                    added(addShopText(withSuggestion(typed(), s)))
                    openAdd()
                  }}
                >
                  {s.title}
                  <span class="muted">{[s.quantity, s.aisle].filter(Boolean).join(' · ')}</span>
                  <Show when={k() === 0}>
                    <kbd>Tab</kbd>
                  </Show>
                </button>
              )}
            </For>
          </div>
        </Show>
      </Show>
      <Show when={!rows().length && editor()?.key !== ADD_KEY}>
        <div class="empty">
          The list is empty. <kbd>o</kbd> adds an item: <code>2 milk</code>, <code>500g flour</code>, <code>batteries #hardware</code>. What
          you've bought before is suggested as you type.
        </div>
      </Show>
      <For each={view().aisles}>
        {(a) => (
          <>
            <Show when={!a.name} fallback={<h3 class="section">{a.name}</h3>}>
              <h3 class="section cart-head">
                Other
                <button class="head-link" disabled={asking() !== null} onClick={() => void organize()} title="Pick an aisle for each of these (:aisles)">
                  {asking() === 'aisles' ? 'Organizing…' : 'Organize with AI'}
                </button>
              </h3>
            </Show>
            <For each={a.items}>{(it) => <Row it={it} />}</For>
          </>
        )}
      </For>
      <Show when={view().cart.length}>
        <h3 class="section cart-head">
          In the cart ({view().cart.length})
          <button class="head-link" onClick={clear} title="Bought: take them off the list (C)">
            Clear <kbd>C</kbd>
          </button>
        </h3>
        <For each={view().cart}>{(it) => <Row it={it} />}</For>
      </Show>
    </div>
  )
}
