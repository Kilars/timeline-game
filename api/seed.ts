// npm run api:seed: loads the bundled fixture decks (src/fixtures/cards.ts) into the local
// database, creating it and its schema if needed. Run it again at any time; it replaces the
// fixture decks' cards and leaves other decks alone.
//
// With the dev pepper (API_ENV=development and no API_PEPPER, as `npm run api:seed` sets it), it
// also stores a known test play code for the private fixture deck. That code is in the repo and
// opens nothing on a server with a real pepper.
//
//   API_DB=path/to/file.sqlite npm run api:seed    another file than api/local.sqlite

import path from 'node:path'
import { fixtureDecks } from '../src/fixtures/cards.ts'
import { pepperFrom } from './src/config.ts'
import { defaultDbPath, openLocalDatabase } from './src/local.ts'
import { DEV_CODE_DECK, DEV_PLAY_CODE, seedDecks, seedDevCode } from './src/seed.ts'

const file = process.env.API_DB || defaultDbPath
const pepper = pepperFrom(process.env)
const db = await openLocalDatabase(file)
try {
  await seedDecks(db, fixtureDecks)
  const cards = fixtureDecks.reduce((sum, deck) => sum + deck.cards.length, 0)
  console.log(`Seeded ${fixtureDecks.length} decks and ${cards} cards into ${path.relative(process.cwd(), file)}`)
  if (await seedDevCode(db, pepper)) {
    console.log(`Test play code for the private deck ${DEV_CODE_DECK} (dev pepper only): ${DEV_PLAY_CODE}`)
  } else {
    console.log('No test code stored: it is only for the dev pepper.')
  }
} finally {
  db.close()
}
