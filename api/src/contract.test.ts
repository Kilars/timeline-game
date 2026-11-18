// The client's API reader (src/data/api.ts) against the real API over a seeded database: what the
// server sends is what the client reads, and the game gets the fixture decks back as they were.

import { afterEach, describe, expect, it } from 'vitest'
import { checkCode, fetchDecks } from '../../src/data/api.ts'
import { fixtureDecks } from '../../src/fixtures/cards.ts'
import { createGame } from '../../src/game/index.ts'
import type { LocalDatabase } from './sqlite.ts'
import { DEV_PLAY_CODE, seedDevCode } from './seed.ts'
import { secretDeck, seededApp, testPepper } from './test-helpers.ts'

let db: LocalDatabase | undefined
afterEach(() => db?.close())

const base = 'http://api.test'

async function api() {
  const seeded = await seededApp([secretDeck])
  db = seeded.db
  const fetch = (url: string, init?: RequestInit) => Promise.resolve(seeded.app.request(url.slice(base.length), init))
  return { db: seeded.db, fetch }
}

async function decksFromApi(codes: string[] = []) {
  const { fetch } = await api()
  return (await fetchDecks(base, { fetch, codes })).decks
}

const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id)

describe('the client reading the API', () => {
  it('gets the public fixture decks back card for card, and no private deck', async () => {
    const decks = await decksFromApi()
    expect(decks.map((deck) => [deck.id, deck.name, deck.kind, deck.visibility])).toEqual([
      ['historie', 'Historie', 'history', 'public'],
      ['familien-testesen', 'Familien Testesen', 'personal', 'public'],
    ])
    for (const deck of decks) {
      const fixture = fixtureDecks.find((candidate) => candidate.id === deck.id)
      expect([...deck.cards].sort(byId)).toEqual([...(fixture?.cards ?? [])].sort(byId))
    }
  })

  it('with the test code, also gets the private fixture deck, card for card, with its role', async () => {
    const { db: database, fetch } = await api()
    await seedDevCode(database, testPepper)
    const { decks, invalidCodes, limited } = await fetchDecks(base, { fetch, codes: [DEV_PLAY_CODE, 'feil-kode'] })
    expect(invalidCodes).toEqual(['feilkode'])
    expect(limited).toBe(false)
    const friends = decks.find((deck) => deck.id === 'vennegjengen-testesen')
    expect(friends).toMatchObject({ visibility: 'private', kind: 'personal', role: 'play' })
    const fixture = fixtureDecks.find((deck) => deck.id === 'vennegjengen-testesen')
    expect([...(friends?.cards ?? [])].sort(byId)).toEqual([...(fixture?.cards ?? [])].sort(byId))
    expect(decks.map((deck) => deck.id)).not.toContain(secretDeck.id)
  })

  it('checks a code and says what it opens, or that it opens nothing', async () => {
    const { db: database, fetch } = await api()
    await seedDevCode(database, testPepper)
    expect(await checkCode(base, ` ${DEV_PLAY_CODE.toUpperCase()}\n`, { fetch })).toEqual({
      status: 'valid',
      role: 'play',
      decks: [{ id: 'vennegjengen-testesen', name: 'Vennegjengen Testesen', kind: 'personal', visibility: 'private', role: 'play' }],
    })
    expect(await checkCode(base, 'feil', { fetch })).toEqual({ status: 'invalid' })
  })

  it('gives cards with no month or day key where the database has NULL', async () => {
    const [deck] = await decksFromApi()
    const marathon = deck?.cards.find((card) => card.id === 'h-marathon')
    expect(marathon && Object.keys(marathon).sort()).toEqual(['description', 'id', 'pool', 'reveal', 'title', 'year'])
  })

  it('gives the same seeded game every time', async () => {
    const first = await decksFromApi()
    db?.close()
    const second = await decksFromApi()
    const game = (decks: typeof first) => createGame(decks.flatMap((deck) => deck.cards), { seed: 7 })
    expect(game(second)).toEqual(game(first))
  })
})
