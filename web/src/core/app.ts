// App singletons, set once at boot (main.tsx).

import type { Store } from './store'
import type { SyncClient } from './sync'

export let store: Store
export let sync: SyncClient

export function setApp(s: Store, c: SyncClient) {
  store = s
  sync = c
}
