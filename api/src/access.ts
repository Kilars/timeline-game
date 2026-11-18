// What a set of codes opens. A code is looked up by its keyed hash (hash.ts), so the code itself
// is never stored or compared. Revoked codes open nothing.

import type { Database, Value } from './db.ts'
import { codeHash } from './hash.ts'
import { MAX_CODE_LENGTH, type Role } from './types.ts'

export interface Access {
  /** The role on every deck, from a master code. Null when no master code was given. */
  all: Role | null
  /** The role on each deck a code opens, by deck id. */
  decks: Map<string, Role>
  /** The role of each code that opens something, by code. */
  valid: Map<string, Role>
  /** The codes that open nothing, in the order given. */
  invalid: string[]
}

/** Access with no codes: public decks only. */
export const NO_ACCESS: Access = { all: null, decks: new Map(), valid: new Map(), invalid: [] }

/** The stronger of two roles: edit includes play. */
export function stronger(a: Role | null | undefined, b: Role | null | undefined): Role | null {
  if (a === 'edit' || b === 'edit') return 'edit'
  return a ?? b ?? null
}

interface CodeRow {
  id: number
  hash: string
  role: Role
  all_decks: number
}

/** Looks up the live codes with these hashes. */
async function liveCodes(db: Database, hashes: readonly string[]): Promise<CodeRow[]> {
  if (hashes.length === 0) return []
  return db.all<CodeRow>(
    `SELECT id, hash, role, all_decks FROM codes
     WHERE revoked_at IS NULL AND hash IN (${hashes.map(() => '?').join(', ')})`,
    hashes,
  )
}

/**
 * What these codes (in their normal form) open together. A code that is empty, too long, unknown
 * or revoked goes in `invalid`.
 */
export async function checkCodes(db: Database, pepper: string, codes: readonly string[]): Promise<Access> {
  const usable = codes.filter((code) => code !== '' && code.length <= MAX_CODE_LENGTH)
  const hashes = new Map<string, string>()
  for (const code of usable) hashes.set(code, await codeHash(pepper, code))

  const rows = await liveCodes(db, [...new Set(hashes.values())])
  const roleByHash = new Map(rows.map((row) => [row.hash, row.role]))
  const valid = new Map<string, Role>()
  const invalid: string[] = []
  for (const code of codes) {
    const role = roleByHash.get(hashes.get(code) ?? '')
    if (role) valid.set(code, role)
    else invalid.push(code)
  }

  let all: Role | null = null
  const decks = new Map<string, Role>()
  for (const row of rows) if (row.all_decks === 1) all = stronger(all, row.role)
  const byId = new Map(rows.map((row) => [row.id, row]))
  const ids: Value[] = rows.filter((row) => row.all_decks === 0).map((row) => row.id)
  if (ids.length > 0) {
    const links = await db.all<{ code_id: number; deck_id: string }>(
      `SELECT code_id, deck_id FROM code_decks WHERE code_id IN (${ids.map(() => '?').join(', ')})`,
      ids,
    )
    for (const link of links) {
      const role = byId.get(link.code_id)?.role
      decks.set(link.deck_id, stronger(decks.get(link.deck_id), role) ?? 'play')
    }
  }
  return { all, decks, valid, invalid }
}

/** The role these codes give on a deck, or null when they do not cover it. */
export function roleOn(access: Access, deckId: string): Role | null {
  return stronger(access.all, access.decks.get(deckId))
}
