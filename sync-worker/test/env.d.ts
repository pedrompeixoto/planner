import type { D1Migration } from 'cloudflare:test'
import type { Env } from '../src/env'

declare global {
  namespace Cloudflare {
    interface Env extends ProvidedEnv {}
    interface GlobalProps {
      mainModule: typeof import('../src/index')
    }
  }
}
interface ProvidedEnv extends Env {
  TEST_MIGRATIONS: D1Migration[]
}
