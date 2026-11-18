// Reading decks and cards. A public deck is open to all. A private deck is open only to a request
// whose codes cover it (access.ts); to anyone else it is never listed, and its cards are never
// returned, as if it did not exist.

import { NO_ACCESS, roleOn, type Access } from './access.ts'
import type { Database, Value } from './db.ts'
import type { CardJson, DeckJson } from './types.ts'

interface CardRow {
  id: string
  title: string
  description: string | null
  reveal: string | null
  year: number
  month: number | null
  day: number | null
  source: string | null
}

const deckOrder = `ORDER BY CASE kind WHEN 'history' THEN 0 ELSE 1 END, name, id`

/**
 * The decks these codes may see: every public deck and every deck a code opens, the history deck
 * first, then by name. Each deck a code covers has the code's role.
 */
export async function visibleDecks(db: Database, access: Access = NO_ACCESS): Promise<DeckJson[]> {
  const opened: Value[] = [...access.decks.keys()]
  const rows = await db.all<DeckJson>(
    access.all
      ? `SELECT id, name, visibility, kind FROM decks ${deckOrder}`
      : `SELECT id, name, visibility, kind FROM decks
         WHERE visibility = 'public'${opened.length > 0 ? ` OR id IN (${opened.map(() => '?').join(', ')})` : ''}
         ${deckOrder}`,
    access.all ? [] : opened,
  )
  return rows.map((row) => withRole(row, access))
}

/** Whether a deck exists and is public. */
export async function isPublicDeck(db: Database, deckId: string): Promise<boolean> {
  const deck = await db.first<{ id: string }>(`SELECT id FROM decks WHERE id = ? AND visibility = 'public'`, [deckId])
  return deck !== null
}

/**
 * The cards of a deck these codes may see, in a fixed order so that a seeded game deals the same
 * cards every time. Null when there is no such deck, or it is private and no code covers it.
 */
export async function deckCards(db: Database, deckId: string, access: Access = NO_ACCESS): Promise<CardJson[] | null> {
  const deck = await db.first<{ visibility: string }>(`SELECT visibility FROM decks WHERE id = ?`, [deckId])
  if (!deck || (deck.visibility !== 'public' && roleOn(access, deckId) === null)) return null
  const rows = await db.all<CardRow>(
    `SELECT id, title, description, reveal, year, month, day, source FROM cards WHERE deck_id = ? ORDER BY id`,
    [deckId],
  )
  return rows.map(cardJson)
}

function withRole(deck: DeckJson, access: Access): DeckJson {
  const role = roleOn(access, deck.id)
  return role ? { ...deck, role } : deck
}

/** A card row as it is sent: columns that are NULL are left out. */
export function cardJson(row: CardRow): CardJson {
  return {
    id: row.id,
    title: row.title,
    ...(row.description !== null && { description: row.description }),
    ...(row.reveal !== null && { reveal: row.reveal }),
    year: row.year,
    ...(row.month !== null && { month: row.month }),
    ...(row.day !== null && { day: row.day }),
    ...(row.source !== null && { source: row.source }),
  }
}
