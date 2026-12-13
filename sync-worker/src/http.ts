export const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  })
}

export const error = (status: number, message: string) => json({ error: message }, status)

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const enc = new TextEncoder()

/** Constant-time token check; hashing first hides the length too. */
export async function authorized(req: Request, token: string | undefined): Promise<boolean> {
  if (!token) throw new HttpError(500, 'SYNC_TOKEN is not configured')
  const header = req.headers.get('Authorization') ?? ''
  const given = header.startsWith('Bearer ') ? header.slice(7) : ''
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(given)),
    crypto.subtle.digest('SHA-256', enc.encode(token)),
  ])
  return crypto.subtle.timingSafeEqual(a, b)
}

/** Reads a JSON body, refusing anything over `maxBytes`. */
export async function readJson(req: Request, maxBytes: number): Promise<unknown> {
  const len = Number(req.headers.get('Content-Length') ?? 0)
  if (len > maxBytes) throw new HttpError(413, 'body too large')
  const text = await req.text()
  if (text.length > maxBytes) throw new HttpError(413, 'body too large')
  try {
    return JSON.parse(text)
  } catch {
    throw new HttpError(400, 'invalid JSON')
  }
}
