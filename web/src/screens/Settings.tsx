import { createSignal, For, Show } from 'solid-js'
import { store, sync } from '../core/app'
import { notifyOn, serverUrl, setServerUrl, setSyncToken, syncToken } from '../core/local'
import { setSetting, setting } from '../core/settings'
import { daysSinceExport, exportJson, importJson } from '../ui/backup'
import { runCommand } from '../ui/commands'
import { useScreenKeys } from '../ui/list'
import { flash } from '../ui/state'

export function Settings() {
  const [url, setUrl] = createSignal(serverUrl())
  const [token, setToken] = createSignal(syncToken())
  useScreenKeys('settings', null, [])

  const save = (e: Event) => {
    e.preventDefault()
    setServerUrl(url().trim())
    setSyncToken(token().trim())
    flash('Saved; syncing…')
    void sync.syncNow().then(() => {
      if (sync.status() === 'error') flash(`Sync failed: ${sync.error()}`, true)
      else if (sync.status() === 'idle') flash('Synced')
    })
  }

  return (
    <div class="settings">
      <header class="screen-head">
        <h1>Settings</h1>
      </header>
      <section class="card">
        <h2>Sync</h2>
        <p class="muted">
          Your Cloudflare Worker URL and the secret token (the <code>SYNC_TOKEN</code> secret). Stored only on this
          device.
        </p>
        <form onSubmit={save} class="form">
          <label>
            Server URL
            <input value={url()} onInput={(e) => setUrl(e.currentTarget.value)} placeholder="https://planner-sync.you.workers.dev" spellcheck={false} />
          </label>
          <label>
            Token
            <input type="password" value={token()} onInput={(e) => setToken(e.currentTarget.value)} autocomplete="off" />
          </label>
          <div class="row">
            <button type="submit">Save and sync</button>
            <span class={'sync sync-' + sync.status()}>
              ● {sync.status()}
              <Show when={sync.error()}> — {sync.error()}</Show>
            </span>
          </div>
          <p class="muted small">
            {store.pendingCount} change(s) waiting to sync. Device: <code>{store.deviceId}</code>
          </p>
        </form>
      </section>
      <section class="card">
        <h2>Agenda</h2>
        <label class="check-label">
          <input
            type="checkbox"
            checked={setting('rolloverDefault')}
            onChange={(e) => setSetting('rolloverDefault', e.currentTarget.checked)}
          />
          New day tasks roll over to the next day when unfinished (<code>:set rollover</code>)
        </label>
        <div class="row">
          <label>
            Hour grid from
            <input
              type="number"
              min="0"
              max="23"
              value={setting('dayStartHour')}
              onChange={(e) => setSetting('dayStartHour', Math.max(0, Math.min(23, +e.currentTarget.value)))}
            />
          </label>
          <label>
            to
            <input
              type="number"
              min="1"
              max="24"
              value={setting('dayEndHour')}
              onChange={(e) => setSetting('dayEndHour', Math.max(1, Math.min(24, +e.currentTarget.value)))}
            />
          </label>
        </div>
        <p class="muted small">Time zone for reminders: {setting('timeZone')}</p>
      </section>
      <section class="card">
        <h2>Meals</h2>
        <label>
          Plan the next two weeks every{' '}
          <select value={String(setting('mealPlanDay'))} onChange={(e) => setSetting('mealPlanDay', +e.currentTarget.value)}>
            <option value="0">— only by hand —</option>
            <For each={['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']}>
              {(d, i) => <option value={String(i() + 1)}>{d}</option>}
            </For>
          </select>
        </label>
        <p class="muted small">
          Starts after you make the first plan yourself (<kbd>gn</kbd> on Meals). It only fills empty meals.
        </p>
      </section>
      <section class="card">
        <h2>Reminders</h2>
        <label class="check-label">
          <input type="checkbox" checked={notifyOn()} onChange={(e) => runCommand(e.currentTarget.checked ? 'notify on' : 'notify off')} />
          Show reminders in this browser (<code>:notify on</code>)
        </label>
      </section>
      <section class="card">
        <h2>Backup</h2>
        <div class="row">
          <button onClick={exportJson}>Export JSON</button>
          <button class="ghost" onClick={importJson}>
            Import JSON
          </button>
        </div>
        <p class="muted small">
          {daysSinceExport() === null ? 'No export from this browser yet.'
            : daysSinceExport() === 0 ? 'Last export: today.' : `Last export: ${daysSinceExport()} days ago.`}
        </p>
      </section>
    </div>
  )
}
