// `:` commands. Screens add their own (e.g. :at, :repeat) while mounted.

import { isLocalDate, keyBetween, uuidv7, type Habit } from '@planner/shared'
import { onCleanup, onMount } from 'solid-js'
import { store, sync } from '../core/app'
import { setNotifyOn } from '../core/local'
import { data } from '../core/derived'
import { setSetting } from '../core/settings'
import { organize, review } from './ai-actions'
import { exportJson, importJson } from './backup'
import { planFromText } from './meal-actions'
import { addHomeText, addShopText } from './shop-actions'
import { flash, setAgendaDate, setAgendaWeek, setScreen, setShowArchive, setShowArchivedHabits, showArchive, showArchivedHabits } from './state'

type Command = (args: string) => void
const global = new Map<string, Command>()
const scoped: Map<string, Command>[] = []

export function useCommands(cmds: Record<string, Command>) {
  onMount(() => {
    const m = new Map(Object.entries(cmds))
    scoped.push(m)
    onCleanup(() => scoped.splice(scoped.indexOf(m), 1))
  })
}

export function runCommand(input: string) {
  const text = input.trim()
  if (!text) return
  const sp = text.indexOf(' ')
  const name = sp < 0 ? text : text.slice(0, sp)
  const args = sp < 0 ? '' : text.slice(sp + 1)
  for (let i = scoped.length - 1; i >= 0; i--) {
    const c = scoped[i]!.get(name)
    if (c) return c(args)
  }
  const c = global.get(name)
  if (c) return c(args)
  flash(`Unknown command: ${name}`, true)
}

const def = (names: string[], fn: Command) => names.forEach((n) => global.set(n, fn))

def(['sync'], () => {
  if (!sync.configured()) return flash('Sync is not set up: :settings', true)
  void sync.syncNow().then(() => flash(sync.status() === 'error' ? `Sync failed: ${sync.error()}` : 'Synced', sync.status() === 'error'))
})

def(['goto', 'g'], (a) => {
  const d = a.trim()
  if (!isLocalDate(d)) return flash(`Not a date (YYYY-MM-DD): ${d}`, true)
  setAgendaDate(d)
  setAgendaWeek(false)
  setScreen('agenda')
})

def(['habit'], (a) => {
  const m = /^(.*\S)\s+(\d+)\s*\/\s*([wm])$/i.exec(a.trim())
  if (!m) return flash('Usage: :habit Gym 3/w  (or /m for a month)', true)
  const hs = data.habits()
  const h: Habit = {
    type: 'habit',
    id: uuidv7(),
    updatedAt: 0,
    deviceId: '',
    deleted: false,
    title: m[1]!,
    target: Math.max(1, +m[2]!),
    period: m[3]!.toLowerCase() === 'w' ? 'week' : 'month',
    archived: false,
    sortKey: keyBetween(hs.length ? hs[hs.length - 1]!.sortKey : null, null),
    createdAt: Date.now(),
  }
  store.commit([h], 'add habit')
  setScreen('habits')
  flash(`Habit: ${h.title} ${h.target}/${h.period}`)
})

def(['set'], (a) => {
  const v = a.trim()
  if (v === 'rollover' || v === 'norollover') {
    setSetting('rolloverDefault', v === 'rollover')
    return flash(`New day tasks ${v === 'rollover' ? 'roll over' : "don't roll over"}`)
  }
  if (v === 'confirm' || v === 'noconfirm') {
    setSetting('confirmDelete', v === 'confirm')
    return flash(v === 'confirm' ? 'Deletes ask first (y/n)' : 'Deletes happen at once (u to undo)')
  }
  const m = /^(daystart|dayend)=(\d+)$/.exec(v)
  if (m) {
    const h = Math.max(0, Math.min(24, +m[2]!))
    setSetting(m[1] === 'daystart' ? 'dayStartHour' : 'dayEndHour', h)
    return flash(`${m[1]} = ${h}`)
  }
  flash('Usage: :set rollover | norollover | confirm | noconfirm | daystart=6 | dayend=23', true)
})

def(['export'], () => exportJson())
def(['import'], () => importJson())
def(['buy'], (a) => {
  const id = addShopText(a)
  if (!id) return flash('Usage: :buy 2 milk  (#aisle optional)', true)
  const it = store.peek('shopItem', id)
  if (it) flash(`On the list: ${it.title}${it.quantity ? ' · ' + it.quantity : ''}`)
})

def(['have'], (a) => {
  const id = addHomeText(a)
  const it = id && store.peek('shopItem', id)
  if (!it) return flash('Usage: :have 1 kg rice', true)
  flash(`At home: ${it.title}${it.stock ? ' · ' + it.stock : ''}`)
})
def(['aisles'], () => void organize())
def(['review'], () => {
  setScreen('shop')
  void review()
})
def(['home'], () => setScreen('home'))
def(['plan'], (a) => planFromText(a, false))
def(['replan'], (a) => planFromText(a, true))

def(['archived'], () => {
  setShowArchivedHabits(!showArchivedHabits())
  setScreen('habits')
})

def(['archive'], () => {
  setShowArchive(!showArchive())
  setScreen('todo')
  flash(showArchive() ? 'Showing completed tasks' : 'Hiding completed tasks')
})
def(['notify'], (a) => {
  const on = a.trim() !== 'off'
  if (on && typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
    void Notification.requestPermission().then((p) => {
      setNotifyOn(p === 'granted')
      flash(p === 'granted' ? 'Reminders on in this browser' : 'Notifications blocked by the browser', p !== 'granted')
    })
    return
  }
  setNotifyOn(on)
  flash(on ? 'Reminders on in this browser' : 'Reminders off in this browser')
})
def(['settings'], () => setScreen('settings'))
def(['today', 't'], () => setScreen('today'))
def(['todo'], () => setScreen('todo'))
def(['agenda'], () => setScreen('agenda'))
def(['habits'], () => setScreen('habits'))
def(['shop'], () => setScreen('shop'))
def(['meals'], () => setScreen('meals'))
def(['recipes'], () => setScreen('recipes'))
def(['undo', 'u'], () => flash(store.undo() ? 'Undone' : 'Nothing to undo'))
def(['redo'], () => flash(store.redo() ? 'Redone' : 'Nothing to redo'))
