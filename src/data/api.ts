// Reading decks from the API (api/), and checking what comes back before it reaches the game.
// The wire format is defined once, in api/src/types.ts.

import {
  CODES_HEADER,
  normalizeCode,
  type CardJson,
  type DeckJson,
  type Role,
} from '../../api/src/types.ts'
import type { Card, Pool } from '../game/index.ts'
import type { Deck } from '../ui/setup.ts'

/** The API could not be reached, answered with an error, or sent something that is not a deck. */
export class ApiError extends Error {
  override name = 'ApiError'
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export interface FetchOptions {
  /** Stands in for the browser's `fetch`, for tests. */
  fetch?: Fetch
  signal?: AbortSignal
}

export interface DeckFetchOptions extends FetchOptions {
  /** The codes the device holds, in their normal form, sent in a header with the requests. */
  codes?: readonly string[]
}

export interface FetchedDecks {
  decks: Deck[]
  /** Codes the server says open nothing any more. The device should forget them. */
  invalidCodes: string[]
  /**
   * The codes were not checked this time (too many failed attempts from here lately), so only
   * public decks came back. The codes may still be good: keep them.
   */
  limited: boolean
}

/**
 * The API address the client was built with (`VITE_API_URL`), without a trailing slash. Null when
 * none is set: the client then plays the bundled fixture decks.
 */
export function apiUrlFrom(value: string | undefined): string | null {
  const url = (value ?? '').trim().replace(/\/+$/, '')
  return url === '' ? null : url
}

/**
 * Every deck the API lists for these codes, each with all its cards. The codes go in a header,
 * never in the address. A deck that is gone by the time its cards are asked for (404, or 429 for a
 * private deck) is left out. Throws `ApiError` for anything else that goes wrong.
 */
export async function fetchDecks(apiUrl: string, options: DeckFetchOptions = {}): Promise<FetchedDecks> {
  const codes = [...new Set((options.codes ?? []).map(normalizeCode).filter((code) => code !== ''))]
  const listJson = await requestJson(`${apiUrl}/decks`, options, { codes })
  const list = parseDeckList(listJson)
  const invalidCodes = parseInvalidCodes(listJson)
  const limited = field(listJson, 'limited') === true
  const good = codes.filter((code) => !invalidCodes.includes(code))
  const decks = await Promise.all(
    list.map(async (deck) => {
      // Only a private deck needs the codes.
      const json = await requestJson(`${apiUrl}/decks/${encodeURIComponent(deck.id)}/cards`, options, {
        codes: deck.visibility === 'private' ? good : [],
        missing: deck.visibility === 'private' ? [404, 429] : [404],
      })
      return json === null ? null : { ...deck, cards: parseCards(json, deck.kind) }
    }),
  )
  return { decks: decks.filter((deck) => deck !== null), invalidCodes, limited }
}

export type CodeCheck =
  | { status: 'valid'; role: Role; decks: Omit<Deck, 'cards'>[] }
  /** The code opens nothing. */
  | { status: 'invalid' }
  /** Too many failed attempts from here lately; the code was not checked. */
  | { status: 'limited' }

/**
 * Asks the API what a code opens (POST /codes/check, the code in the body). Throws `ApiError` when
 * the API cannot be reached or answers with something else.
 */
export async function checkCode(apiUrl: string, code: string, options: FetchOptions = {}): Promise<CodeCheck> {
  const response = await send(`${apiUrl}/codes/check`, options, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: normalizeCode(code) }),
  })
  if (response.status === 403) return { status: 'invalid' }
  if (response.status === 429) return { status: 'limited' }
  const json = await readJson(response, `${apiUrl}/codes/check`)
  const role = field(json, 'role')
  if (role !== 'play' && role !== 'edit') throw new ApiError('The code check has no role')
  return { status: 'valid', role, decks: parseDeckList(json) }
}

async function send(url: string, options: FetchOptions, init: RequestInit): Promise<Response> {
  const { fetch: fetchFn = (input, request) => fetch(input, request), signal } = options
  try {
    return await fetchFn(url, { ...init, signal })
  } catch (error) {
    throw new ApiError(`Could not reach ${url}`, { cause: error })
  }
}

async function readJson(response: Response, url: string): Promise<unknown> {
  if (!response.ok) throw new ApiError(`${url} answered ${response.status}`)
  try {
    return await response.json()
  } catch (error) {
    throw new ApiError(`${url} did not send JSON`, { cause: error })
  }
}

/**
 * GETs a URL and reads its JSON, with the codes in a header when there are any. Null when the
 * answer has one of the `missing` statuses.
 */
async function requestJson(
  url: string,
  options: FetchOptions,
  { codes = [], missing = [] }: { codes?: readonly string[]; missing?: readonly number[] },
): Promise<unknown> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (codes.length > 0) headers[CODES_HEADER] = codes.join(',')
  const response = await send(url, options, { headers })
  if (missing.includes(response.status)) return null
  return readJson(response, url)
}

function parseInvalidCodes(json: unknown): string[] {
  const value = field(json, 'invalidCodes')
  if (value === undefined) return []
  if (!Array.isArray(value) || !value.every((code) => typeof code === 'string')) {
    throw new ApiError('The deck list has a bad "invalidCodes"')
  }
  return value.map(normalizeCode)
}

/** The decks in the body of GET /decks or POST /codes/check, checked. */
export function parseDeckList(json: unknown): Omit<Deck, 'cards'>[] {
  const decks = field(json, 'decks')
  if (!Array.isArray(decks)) throw new ApiError('The deck list has no "decks" array')
  return decks.map((value: unknown): Omit<Deck, 'cards'> => {
    const deck = value as Partial<Record<keyof DeckJson, unknown>>
    if (!isObject(value) || !isText(deck.id) || typeof deck.name !== 'string') {
      throw new ApiError(`Not a deck: ${JSON.stringify(value)}`)
    }
    if (deck.kind !== 'history' && deck.kind !== 'personal') {
      throw new ApiError(`Deck ${deck.id} has an unknown kind`)
    }
    if (deck.visibility !== 'public' && deck.visibility !== 'private') {
      throw new ApiError(`Deck ${deck.id} has an unknown visibility`)
    }
    if (deck.role !== undefined && deck.role !== 'play' && deck.role !== 'edit') {
      throw new ApiError(`Deck ${deck.id} has an unknown role`)
    }
    const result: Omit<Deck, 'cards'> = { id: deck.id, name: deck.name, kind: deck.kind, visibility: deck.visibility }
    if (deck.role !== undefined) result.role = deck.role
    return result
  })
}

/**
 * The body of GET /decks/:id/cards, checked and made into cards for the rules, with the pool set
 * from the deck's kind. A month, day, description or reveal that is missing or null is left out of the card
 * (the rules read an absent month or day as "not known"). The source is not needed for play.
 */
export function parseCards(json: unknown, pool: Pool): Card[] {
  const cards = field(json, 'cards')
  if (!Array.isArray(cards)) throw new ApiError('The card list has no "cards" array')
  return cards.map((value: unknown): Card => {
    const card = value as Partial<Record<keyof CardJson, unknown>>
    if (!isObject(value) || !isText(card.id) || !isText(card.title) || !Number.isInteger(card.year)) {
      throw new ApiError(`Not a card: ${JSON.stringify(value)}`)
    }
    const result: Card = { id: card.id, title: card.title, year: card.year as number, pool }
    if (card.description !== undefined && card.description !== null) {
      if (typeof card.description !== 'string') throw new ApiError(`Card ${card.id} has a bad description`)
      result.description = card.description
    }
    if (card.reveal !== undefined && card.reveal !== null) {
      if (typeof card.reveal !== 'string') throw new ApiError(`Card ${card.id} has a bad reveal line`)
      result.reveal = card.reveal
    }
    const month = optionalPart(card.month, 12, card.id, 'month')
    const day = optionalPart(card.day, 31, card.id, 'day')
    if (day !== undefined && month === undefined) {
      throw new ApiError(`Card ${card.id} has a day but no month`)
    }
    if (month !== undefined) result.month = month
    if (day !== undefined) result.day = day
    return result
  })
}

/** A month or day: absent when missing or null, otherwise a whole number from 1 to `max`. */
function optionalPart(value: unknown, max: number, id: string, name: string): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) {
    throw new ApiError(`Card ${id} has a bad ${name}`)
  }
  return value
}

function field(json: unknown, name: string): unknown {
  return isObject(json) ? (json as Record<string, unknown>)[name] : undefined
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}
