import type { Env } from './env'
import { authorized, CORS, error, HttpError, json, readJson } from './http'
import { parseSyncRequest, sync } from './sync'

const MAX_BODY = 8 * 1024 * 1024

async function route(req: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(req.url)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (pathname === '/health') return json({ ok: true })

  if (pathname === '/sync') {
    if (req.method !== 'POST') return error(405, 'method not allowed')
    if (!(await authorized(req, env.SYNC_TOKEN))) return error(401, 'unauthorized')
    const body = parseSyncRequest(await readJson(req, MAX_BODY))
    return json(await sync(env, body))
  }

  return error(404, 'not found')
}

export default {
  async fetch(req, env): Promise<Response> {
    try {
      return await route(req, env)
    } catch (e) {
      if (e instanceof HttpError) return error(e.status, e.message)
      console.error(e)
      return error(500, 'internal error')
    }
  },
} satisfies ExportedHandler<Env>
