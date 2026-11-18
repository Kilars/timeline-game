// The wire format: what the API sends and what it reads from a request. The client reads it in
// src/data/api.ts and checks it on the way in. This is the one file of api/ the client may import,
// so it holds no Node code and no secrets.

export type Visibility = 'public' | 'private'
export type Kind = 'history' | 'personal'
/** What a code lets you do with a deck. An edit code also lets you play. */
export type Role = 'play' | 'edit'

/** GET /decks: `{ decks: DeckJson[] }`, plus the fields in `DeckListJson` when codes were sent. */
export interface DeckJson {
  id: string
  name: string
  visibility: Visibility
  kind: Kind
  /**
   * What the codes sent with the request allow for this deck. Absent when no code covers it, which
   * for a public deck just means anyone may play it.
   */
  role?: Role
}

export interface DeckListJson {
  decks: DeckJson[]
  /**
   * The codes sent with the request that open nothing (unknown, revoked or replaced), in their
   * normal form. Present when codes were sent and checked. The client forgets these.
   */
  invalidCodes?: string[]
  /**
   * True when codes were sent but not checked, because this client has made too many failed
   * attempts lately. Only public decks are listed; the codes may still be good, so keep them.
   */
  limited?: true
}

/**
 * GET /decks/:id/cards: `{ cards: CardJson[] }`. Fields with no value in the database are left out,
 * never sent as null: a card known only by its year has no `month` and no `day`.
 */
export interface CardJson {
  id: string
  title: string
  /** Shown with the title while placing, and kept after. Never gives the date away. */
  description?: string
  reveal?: string
  year: number
  month?: number
  day?: number
  source?: string
}

/**
 * POST /codes/check with `{ code }`: 200 with what the code opens, 403 `{ error: 'invalid_code' }`
 * when it opens nothing, 429 `{ error: 'too_many_attempts' }` after too many failed attempts.
 */
export interface CodeCheckJson {
  role: Role
  /** Every deck the code opens, each with the code's role. */
  decks: DeckJson[]
}

/**
 * The request header that carries the codes a device holds, in their normal form, separated by
 * commas. Sent with GET /decks and GET /decks/:id/cards. Codes never go in a URL, where they would
 * end up in logs.
 */
export const CODES_HEADER = 'Tidslinje-Codes'

/** The most codes one request may carry. */
export const MAX_CODES = 20

/** The longest a code may be in its normal form. Longer text is never a code. */
export const MAX_CODE_LENGTH = 100

/**
 * A code in its normal form, as it is hashed and sent: lower case, with everything but letters a
 * to z and digits taken out. So "ABCDE-fghjk " and "abcdefghjk" are the same code, and a pasted
 * code with a stray space or line break still works. Empty when nothing is left.
 */
export function normalizeCode(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '')
}
