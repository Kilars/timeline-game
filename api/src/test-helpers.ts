// Shared by the API tests: a fresh in-memory database with the schema, seeded on request.

import { fixtureDecks } from '../../src/fixtures/cards.ts'
import { createApp, type AppOptions } from './app.ts'
import { DEV_PEPPER } from './config.ts'
import { openLocalDatabase } from './local.ts'
import { seedDecks, type SeedDeck } from './seed.ts'
import type { LocalDatabase } from './sqlite.ts'

export const testOrigin = 'http://127.0.0.1:4173'

/** The pepper the tests run with: the dev pepper, as on this machine. */
export const testPepper = DEV_PEPPER

/** The header the tests put a made-up client address in, so the rate limit can tell clients apart. */
export const testIpHeader = 'X-Test-Client'

/** A private deck that no response may mention. Its names are made up for the tests. */
export const secretDeck: SeedDeck = {
  id: 'hemmelig-stokk',
  name: 'Hemmelig stokk',
  kind: 'personal',
  visibility: 'private',
  cards: [{ id: 'hemmelig-1', title: 'Hemmelig hendelse', reveal: 'Skal aldri vises.', year: 2001 }],
}

/** A second private deck, so a code can open more than one. */
export const otherSecretDeck: SeedDeck = {
  id: 'annen-stokk',
  name: 'Annen stokk',
  kind: 'personal',
  visibility: 'private',
  cards: [{ id: 'annen-1', title: 'Annen hendelse', reveal: 'Heller ikke denne.', year: 2002 }],
}

/** An in-memory database with the schema, seeded with the fixture decks and `extra`. */
export async function seededDatabase(extra: readonly SeedDeck[] = []): Promise<LocalDatabase> {
  const db = await openLocalDatabase(':memory:')
  await seedDecks(db, [...fixtureDecks, ...extra])
  return db
}

/** The API over a seeded in-memory database. */
export async function seededApp(extra: readonly SeedDeck[] = [], options: Partial<AppOptions> = {}) {
  const db = await seededDatabase(extra)
  return { db, app: createApp({ db, origins: [testOrigin], pepper: testPepper, ipHeader: testIpHeader, ...options }) }
}
