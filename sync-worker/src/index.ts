import { organize, parseAislesRequest, parseReviewRequest, review } from './ai'
import type { Env } from './env'
import { authorized, CORS, error, HttpError, json, readJson } from './http'
import { handlePush, runCron } from './push'
import { parseSyncRequest, sync } from './sync'

const MAX_BODY = 8 * 1024 * 1024
const MAX_AI_BODY = 256 * 1024

async function route(req: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(req.url)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (pathname === '/health') return json({ ok: true })

  if (pathname === '/sync' || pathname === '/aisles' || pathname === '/review' || pathname.startsWith('/push/')) {
    if (!(await authorized(req, env.SYNC_TOKEN))) return error(401, 'unauthorized')
    if (pathname === '/sync') {
      if (req.method !== 'POST') return error(405, 'method not allowed')
      return json(await sync(env, parseSyncRequest(await readJson(req, MAX_BODY))))
    }
    if (pathname === '/aisles' || pathname === '/review') {
      if (req.method !== 'POST') return error(405, 'method not allowed')
      const asked = await readJson(req, MAX_AI_BODY)
      return json(pathname === '/aisles' ? await organize(env, parseAislesRequest(asked)) : await review(env, parseReviewRequest(asked)))
    }
    const body = req.method === 'POST' ? await readJson(req, 16 * 1024) : null
    return handlePush(pathname, req, env, body)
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
  async scheduled(_event, env, ctx): Promise<void> {
    ctx.waitUntil(
      runCron(env).then(
        (r) => r.due && console.log('reminders', r),
        (e) => console.error('cron failed', e),
      ),
    )
  },
} satisfies ExportedHandler<Env>
