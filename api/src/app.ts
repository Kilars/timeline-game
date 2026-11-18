// The HTTP API. Portable: it runs on Node now (local.ts) and can run on a hosted runtime such as
// Cloudflare Workers later, given a `Database` and the pepper for that host (ADR 0007). It only
// reads: codes are made and revoked by the owner's code script (api/codes.ts), not over HTTP.
//
// Codes come in the `Tidslinje-Codes` header (GET) or the body of POST /codes/check, never in a URL.
// A request without a good code for a private deck is answered exactly as if the deck did not exist.

import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'
import { checkCodes, NO_ACCESS, type Access } from './access.ts'
import { DEFAULT_ATTEMPT_LIMIT, lockedFor, recordFailures, type AttemptLimit } from './attempts.ts'
import type { Database } from './db.ts'
import { deckCards, isPublicDeck, visibleDecks } from './decks.ts'
import { clientKey } from './hash.ts'
import {
  CODES_HEADER,
  MAX_CODE_LENGTH,
  MAX_CODES,
  normalizeCode,
  type CodeCheckJson,
  type DeckListJson,
} from './types.ts'

export interface AppOptions {
  db: Database
  /** The web origins allowed to call the API from a browser, such as `https://kilars.github.io`. */
  origins: readonly string[]
  /** The secret the codes are hashed with (config.ts, `pepperFrom`). */
  pepper: string
  /**
   * A request header that holds the client's address, set by the proxy in front, such as
   * `CF-Connecting-IP`. When it is missing or not set, `clientAddress` is asked.
   */
  ipHeader?: string | null
  /** The address of the connection, from the runtime. Missing in tests that call `app.request`. */
  clientAddress?: (c: Context) => string | undefined
  /** How many failed codes a client may try, and in how long. */
  attempts?: AttemptLimit
  /** The clock, in milliseconds. For tests. */
  now?: () => number
}

class BadRequest extends Error {}

/** The codes in the request header, in their normal form, without duplicates or empty ones. */
function headerCodes(c: Context): string[] {
  const value = c.req.header(CODES_HEADER)
  if (value === undefined) return []
  const codes = [...new Set(value.split(',').map(normalizeCode))].filter((code) => code !== '')
  if (codes.length > MAX_CODES) throw new BadRequest(`More than ${MAX_CODES} codes`)
  return codes
}

export function createApp(options: AppOptions) {
  const { db, origins, pepper, ipHeader = null, clientAddress, attempts = DEFAULT_ATTEMPT_LIMIT } = options
  const now = options.now ?? Date.now
  const app = new Hono()

  app.use(
    '*',
    cors({
      origin: (origin) => (origins.includes(origin) ? origin : null),
      allowMethods: ['GET', 'POST'],
      allowHeaders: ['Content-Type', CODES_HEADER],
      maxAge: 600,
    }),
  )

  // What one device may see depends on its codes, so nothing may be kept by a cache on the way.
  app.use('*', async (c, next) => {
    await next()
    c.header('Cache-Control', 'no-store')
  })

  /** The client's address, hashed, for the rate limit. */
  function client(c: Context): Promise<string> {
    const forwarded = ipHeader ? c.req.header(ipHeader)?.split(',')[0]?.trim() : undefined
    return clientKey(pepper, forwarded || clientAddress?.(c) || 'unknown')
  }

  type Checked = { access: Access; limited: false } | { access: typeof NO_ACCESS; limited: true; retryMs: number }

  /**
   * Checks the codes for this client, unless it is locked out, and counts the ones that open
   * nothing against it.
   */
  async function check(c: Context, codes: readonly string[]): Promise<Checked> {
    if (codes.length === 0) return { access: NO_ACCESS, limited: false }
    const key = await client(c)
    const time = now()
    const retryMs = await lockedFor(db, key, time, attempts)
    if (retryMs > 0) return { access: NO_ACCESS, limited: true, retryMs }
    const access = await checkCodes(db, pepper, codes)
    await recordFailures(db, key, access.invalid.length, time, attempts)
    return { access, limited: false }
  }

  function tooMany(c: Context, retryMs: number) {
    c.header('Retry-After', String(Math.ceil(retryMs / 1000)))
    return c.json({ error: 'too_many_attempts' }, 429)
  }

  const notFound = (c: Context) => c.json({ error: 'not_found' }, 404)

  app.get('/decks', async (c) => {
    const codes = headerCodes(c)
    const checked = await check(c, codes)
    const body: DeckListJson = { decks: await visibleDecks(db, checked.access) }
    if (checked.limited) body.limited = true
    else if (codes.length > 0) body.invalidCodes = checked.access.invalid
    return c.json(body)
  })

  app.get('/decks/:id/cards', async (c) => {
    const id = c.req.param('id')
    const codes = headerCodes(c)
    // A public deck needs no code, so codes sent with it are not checked or counted.
    if (await isPublicDeck(db, id)) return c.json({ cards: await deckCards(db, id) })
    // An unknown deck and a private one get the same answers, so a private deck is not given away.
    if (codes.length === 0) return notFound(c)
    const checked = await check(c, codes)
    if (checked.limited) return tooMany(c, checked.retryMs)
    const cards = await deckCards(db, id, checked.access)
    if (!cards) return notFound(c)
    return c.json({ cards })
  })

  app.post('/codes/check', async (c) => {
    let body: unknown
    try {
      body = await c.req.json()
    } catch {
      throw new BadRequest('The body is not JSON')
    }
    const text = typeof body === 'object' && body !== null ? (body as { code?: unknown }).code : undefined
    if (typeof text !== 'string' || text.length > MAX_CODE_LENGTH * 4) throw new BadRequest('No code')
    const code = normalizeCode(text)
    const checked = await check(c, [code])
    if (checked.limited) return tooMany(c, checked.retryMs)
    const role = checked.access.valid.get(code)
    if (!role) return c.json({ error: 'invalid_code' }, 403)
    const decks = (await visibleDecks(db, checked.access)).filter((deck) => deck.role !== undefined)
    const answer: CodeCheckJson = { role, decks }
    return c.json(answer)
  })

  app.notFound(notFound)

  app.onError((error, c) => {
    if (error instanceof BadRequest) return c.json({ error: 'bad_request' }, 400)
    console.error(error)
    return c.json({ error: 'server_error' }, 500)
  })

  return app
}
