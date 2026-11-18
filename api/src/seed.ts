// Loads decks into a database: locally, the bundled fixture decks (fictional or public history
// only), and a known test code for the private one. Real personal cards never go in the repo, so
// they never come through here.

import { DEV_PEPPER } from './config.ts'
import type { Database, Statement } from './db.ts'
import { codeHash } from './hash.ts'
import { normalizeCode, type Kind, type Visibility } from './types.ts'

export interface SeedDeck {
  id: string
  name: string
  kind: Kind
  visibility: Visibility
  cards: readonly {
    id: string
    title: string
    description?: string
    reveal?: string
    year: number
    month?: number
    day?: number
    source?: string
  }[]
}

/**
 * Writes these decks, all or nothing. A deck that is already there gets the name, kind and
 * visibility given here, and its cards are replaced by these. Other decks are left alone.
 */
export async function seedDecks(db: Database, decks: readonly SeedDeck[]): Promise<void> {
  const statements: Statement[] = []
  for (const deck of decks) {
    statements.push(
      {
        sql: `INSERT INTO decks (id, name, visibility, kind) VALUES (?, ?, ?, ?)
              ON CONFLICT (id) DO UPDATE SET
                name = excluded.name, visibility = excluded.visibility, kind = excluded.kind`,
        params: [deck.id, deck.name, deck.visibility, deck.kind],
      },
      { sql: 'DELETE FROM cards WHERE deck_id = ?', params: [deck.id] },
      ...deck.cards.map((card) => ({
        sql: `INSERT INTO cards (id, deck_id, title, description, reveal, year, month, day, source)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          card.id,
          deck.id,
          card.title,
          card.description ?? null,
          card.reveal ?? null,
          card.year,
          card.month ?? null,
          card.day ?? null,
          card.source ?? null,
        ],
      })),
    )
  }
  await db.batch(statements)
}

/** The private fixture deck that the test code opens. */
export const DEV_CODE_DECK = 'vennegjengen-testesen'

/**
 * A play code for the private fixture deck, for local development and the tests. It is in the
 * repo, so it is no secret, and it is only stored hashed with the dev pepper: on a server with a
 * real pepper it opens nothing.
 */
export const DEV_PLAY_CODE = 'test-vennegjengen-testesen'

/**
 * Stores `DEV_PLAY_CODE` for the private fixture deck, hashed with the dev pepper. Does nothing
 * with any other pepper, and nothing when it is already there.
 */
export async function seedDevCode(db: Database, pepper: string): Promise<boolean> {
  if (pepper !== DEV_PEPPER) return false
  const hash = await codeHash(pepper, normalizeCode(DEV_PLAY_CODE))
  await db.batch([
    {
      sql: `INSERT INTO codes (hash, role, all_decks, label, created_at) VALUES (?, 'play', 0, ?, ?)
            ON CONFLICT (hash) DO NOTHING`,
      params: [hash, 'Test code from the seed, dev pepper only', new Date().toISOString()],
    },
    {
      sql: `INSERT OR IGNORE INTO code_decks (code_id, deck_id) SELECT id, ? FROM codes WHERE hash = ?`,
      params: [DEV_CODE_DECK, hash],
    },
  ])
  return true
}
