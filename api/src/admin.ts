// Managing codes, for the owner's code script (api/codes.ts). Works on any `Database`, so the same
// functions can later be pointed at the hosted database (T8). Not reachable over HTTP.
//
// A new code is returned once, when it is made. Only its keyed hash is stored, so it cannot be
// shown again: a lost code is replaced, not looked up.

import type { Database, Statement, Value } from './db.ts'
import { codeHash } from './hash.ts'
import { normalizeCode, type Role } from './types.ts'

/**
 * Letters and digits that are hard to mistake for each other: no i, l, o, 0 or 1. Thirty-one of
 * them, so each character of a code carries almost five bits.
 */
export const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

/** An edit code: 40 characters, about 198 bits. Made for pasting. */
export const EDIT_CODE_LENGTH = 40
/** A play code: 10 characters in two groups, about 49 bits. Short enough to type. */
export const PLAY_CODE_LENGTH = 10

/** A new random code for this role, from the system's secure random source. */
export function generateCode(role: Role): string {
  const length = role === 'edit' ? EDIT_CODE_LENGTH : PLAY_CODE_LENGTH
  const limit = 256 - (256 % CODE_ALPHABET.length)
  let code = ''
  while (code.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
      // Bytes past the last whole round of the alphabet are skipped, so every character is as likely.
      if (byte < limit && code.length < length) code += CODE_ALPHABET[byte % CODE_ALPHABET.length]
    }
  }
  // Groups of five are easier to read out and to type. The dashes are not part of the code.
  return code.match(/.{1,5}/g)?.join('-') ?? code
}

export interface CodeInfo {
  id: number
  role: Role
  /** True for a master code, which opens every deck. */
  allDecks: boolean
  /** The decks a code that is not a master code opens, by id and name. */
  decks: { id: string; name: string }[]
  label: string | null
  createdAt: string | null
  revokedAt: string | null
}

export interface NewCode {
  id: number
  /** The code itself. Shown once; never stored. */
  code: string
}

export class CodeError extends Error {
  override name = 'CodeError'
}

export interface CreateOptions {
  role: Role
  /** The decks the code opens. Leave empty for a master code. */
  decks?: readonly string[]
  /** A master code: opens every deck there is and will be. Edit codes only. */
  all?: boolean
  label?: string | null
  /** The clock, for tests. */
  now?: () => Date
  /** Stands in for `generateCode`, for tests. */
  generate?: (role: Role) => string
}

/** Checks the options and returns the statements that store a new code, with the code. */
async function newCode(db: Database, pepper: string, options: CreateOptions): Promise<{ code: string; hash: string; statements: Statement[] }> {
  const { role, all = false, label = null, now = () => new Date(), generate = generateCode } = options
  const decks = [...new Set(options.decks ?? [])]
  if (role !== 'play' && role !== 'edit') throw new CodeError(`The role must be play or edit, not "${String(role)}"`)
  if (all && role !== 'edit') throw new CodeError('Only an edit code can open every deck (--all)')
  if (all && decks.length > 0) throw new CodeError('A code opens either every deck (--all) or the decks named, not both')
  if (!all && decks.length === 0) throw new CodeError('Name at least one deck (--deck <id>), or --all for a master edit code')
  if (decks.length > 0) {
    const found = await db.all<{ id: string }>(
      `SELECT id FROM decks WHERE id IN (${decks.map(() => '?').join(', ')})`,
      decks,
    )
    const known = new Set(found.map((row) => row.id))
    const missing = decks.filter((id) => !known.has(id))
    if (missing.length > 0) throw new CodeError(`No deck with the id ${missing.map((id) => `"${id}"`).join(', ')}`)
  }

  // A new code is all but sure to be new; try again in the unlikely case that it is not.
  for (let tries = 0; tries < 5; tries++) {
    const code = generate(role)
    const hash = await codeHash(pepper, normalizeCode(code))
    if (await db.first('SELECT id FROM codes WHERE hash = ?', [hash])) continue
    const statements: Statement[] = [
      {
        sql: 'INSERT INTO codes (hash, role, all_decks, label, created_at) VALUES (?, ?, ?, ?, ?)',
        params: [hash, role, all ? 1 : 0, label, now().toISOString()],
      },
      ...decks.map((deck) => ({
        sql: 'INSERT INTO code_decks (code_id, deck_id) SELECT id, ? FROM codes WHERE hash = ?',
        params: [deck, hash] as Value[],
      })),
    ]
    return { code, hash, statements }
  }
  throw new CodeError('Could not make a new code that is not in use. Try again.')
}

async function idOf(db: Database, hash: string): Promise<number> {
  const row = await db.first<{ id: number }>('SELECT id FROM codes WHERE hash = ?', [hash])
  if (!row) throw new Error('The new code was not stored')
  return row.id
}

/** Makes and stores a new code. The code is in the answer and nowhere else. */
export async function createCode(db: Database, pepper: string, options: CreateOptions): Promise<NewCode> {
  const { code, hash, statements } = await newCode(db, pepper, options)
  await db.batch(statements)
  return { id: await idOf(db, hash), code }
}

/** Every code, newest last, with what it opens. Never the code or its hash. */
export async function listCodes(db: Database): Promise<CodeInfo[]> {
  const rows = await db.all<{
    id: number
    role: Role
    all_decks: number
    label: string | null
    created_at: string | null
    revoked_at: string | null
  }>('SELECT id, role, all_decks, label, created_at, revoked_at FROM codes ORDER BY id')
  const links = await db.all<{ code_id: number; id: string; name: string }>(
    `SELECT code_decks.code_id, decks.id, decks.name FROM code_decks
     JOIN decks ON decks.id = code_decks.deck_id ORDER BY decks.name, decks.id`,
  )
  return rows.map((row) => ({
    id: row.id,
    role: row.role,
    allDecks: row.all_decks === 1,
    decks: links.filter((link) => link.code_id === row.id).map(({ id, name }) => ({ id, name })),
    label: row.label,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
  }))
}

async function liveCode(db: Database, id: number): Promise<CodeInfo> {
  const code = (await listCodes(db)).find((info) => info.id === id)
  if (!code) throw new CodeError(`No code with the id ${id}`)
  if (code.revokedAt) throw new CodeError(`Code ${id} was revoked ${code.revokedAt}`)
  return code
}

const revoke = (id: number, at: Date): Statement => ({
  sql: 'UPDATE codes SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL',
  params: [at.toISOString(), id],
})

/** Revokes a code: from now on it opens nothing. Its decks are not touched. */
export async function revokeCode(db: Database, id: number, now = () => new Date()): Promise<void> {
  await liveCode(db, id)
  await db.batch([revoke(id, now())])
}

/**
 * Replaces a code, say one that has leaked: a new code with the same role, decks and label, and
 * the old one revoked, in one step. The new code is in the answer and nowhere else.
 */
export async function replaceCode(
  db: Database,
  pepper: string,
  id: number,
  options: Pick<CreateOptions, 'now' | 'generate'> = {},
): Promise<NewCode> {
  const old = await liveCode(db, id)
  const now = options.now ?? (() => new Date())
  const { code, hash, statements } = await newCode(db, pepper, {
    ...options,
    role: old.role,
    all: old.allDecks,
    decks: old.decks.map((deck) => deck.id),
    label: old.label,
  })
  await db.batch([revoke(id, now()), ...statements])
  return { id: await idOf(db, hash), code }
}
