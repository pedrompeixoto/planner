import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './styles.css'
import { render } from 'solid-js/web'
import { setApp } from './core/app'
import { refreshToday, setClockOffset } from './core/clock'
import { initDerived } from './core/derived'
import { PlannerDB } from './core/idb'
import { deviceId, serverUrl, syncToken } from './core/local'
import { ensureTimeZone } from './core/settings'
import { Store } from './core/store'
import { SyncClient } from './core/sync'
import { startReminders } from './reminders/web-reminders'
import { App } from './ui/App'
import { backupHint } from './ui/backup'
import { runWeeklyPlan } from './ui/meal-actions'

async function boot() {
  const t0 = performance.now()
  const store = new Store(new PlannerDB(), deviceId())
  await store.load()
  setClockOffset(await store.getMeta<number>('clockOffset', 0))
  const sync = new SyncClient(store, {
    url: serverUrl,
    token: syncToken,
    // the weekly meal plan runs after a sync, so it never fills over another device's changes
    onSynced: () => {
      ensureTimeZone()
      runWeeklyPlan()
    },
  })
  setApp(store, sync)
  if (import.meta.env.DEV) Object.assign(window, { __planner: { store, sync } })
  initDerived()
  refreshToday()
  render(() => <App />, document.getElementById('root')!)
  console.info(`planner: ready in ${Math.round(performance.now() - t0)} ms`)
  if (!sync.configured()) ensureTimeZone()
  sync.start()
  startReminders()
  setTimeout(backupHint, 3000)
  window.addEventListener('pagehide', () => void store.flush())
}

void boot()
