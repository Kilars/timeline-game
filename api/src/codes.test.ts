// Codes over HTTP (ADR 0003): a private deck reaches a request only with a good code for it, codes
// are stored as keyed hashes, and failed attempts are rate limited.

import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import { fixtureDecks } from '../../src/fixtures/cards.ts'
import { createCode, revokeCode, replaceCode } from './admin.ts'
import { DEFAULT_ATTEMPT_LIMIT } from './attempts.ts'
import type { AppOptions } from './app.ts'
import { DEV_PEPPER } from './config.ts'
import { codeHash } from './hash.ts'
import { DEV_PLAY_CODE, seedDevCode } from './seed.ts'
import type { LocalDatabase } from './sqlite.ts'
import { otherSecretDeck, secretDeck, seededApp, testIpHeader, testPepper } from './test-helpers.ts'
import { CODES_HEADER, MAX_CODES, normalizeCode, type CodeCheckJson, type DeckListJson } from './types.ts'

let db: LocalDatabase | undefined
afterEach(() => {
  db?.close()
  // A test that makes no database must not close the last one again.
  db = undefined
})

const friends = fixtureDecks.find((deck) => deck.id === 'vennegjengen-testesen')
if (!friends) throw new Error('The fixture should have a private friends deck')

/** Every private deck in the test database, with the names and card titles no stranger may see. */
const privateDecks = [secretDeck, otherSecretDeck, friends]

async function setup(options: Partial<AppOptions> = {}) {
  const seeded = await seededApp([secretDeck, otherSecretDeck], options)
  db = seeded.db
  const { app } = seeded
  const database = seeded.db
  return {
    app,
    db: database,
    /** GET with these codes in the header, from this client address. */
    get: (path: string, codes: string[] = [], client = '203.0.113.1') =>
      app.request(path, {
        headers: { ...(codes.length > 0 && { [CODES_HEADER]: codes.join(',') }), [testIpHeader]: client },
      }),
    /** POST /codes/check from this client address. */
    check: (code: unknown, client = '203.0.113.1') =>
      app.request('/codes/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [testIpHeader]: client },
        body: JSON.stringify({ code }),
      }),
    play: (deck: string) => createCode(database, testPepper, { role: 'play', decks: [deck] }),
  }
}

async function deckIds(response: Response): Promise<string[]> {
  const body = (await response.json()) as DeckListJson
  return body.decks.map((deck) => deck.id)
}

/** Nothing from a private deck in this text: not its id, its name or any card title. */
function expectNothingPrivate(text: string, decks = privateDecks) {
  for (const deck of decks) {
    expect(text, deck.id).not.toContain(deck.id)
    expect(text, deck.id).not.toContain(deck.name)
    for (const card of deck.cards) expect(text, card.id).not.toContain(card.title)
  }
}

describe('a private deck without a good code', () => {
  it('is not listed and its cards are not returned without a code, with a wrong code, or with a revoked one', async () => {
    const api = await setup()
    const { id, code } = await api.play(secretDeck.id)
    const revoked = await api.play(secretDeck.id)
    await revokeCode(api.db, revoked.id)

    const unknownCards = await (await api.get('/decks/finnes-ikke/cards')).text()
    for (const codes of [[], ['feil-kode'], [revoked.code]]) {
      const list = await api.get('/decks', codes)
      expect(list.status).toBe(200)
      expectNothingPrivate(await list.text())
      for (const deck of privateDecks) {
        const cards = await api.get(`/decks/${deck.id}/cards`, codes)
        expect(cards.status, `${deck.id} with ${codes.join()}`).toBe(404)
        // The same answer as for a deck that does not exist.
        expect(await cards.text()).toBe(unknownCards)
      }
    }
    // The good code still opens its deck: the revoked one was a different code.
    expect(id).not.toBe(revoked.id)
    expect(await deckIds(await api.get('/decks', [code]))).toContain(secretDeck.id)
  })

  it('is not opened by a code for another deck', async () => {
    const api = await setup()
    const { code } = await api.play(otherSecretDeck.id)
    const text = await (await api.get('/decks', [code])).text()
    expectNothingPrivate(text, [secretDeck, friends])
    expect((await api.get(`/decks/${secretDeck.id}/cards`, [code])).status).toBe(404)
  })

  it('is not opened by a code hashed with another pepper', async () => {
    // The seed's test code is stored with the dev pepper; a server with a real pepper never accepts it.
    const api = await setup({ pepper: 'a-real-pepper-that-is-long-enough-for-the-server' })
    await seedDevCode(api.db, DEV_PEPPER)
    expect((await api.check(DEV_PLAY_CODE)).status).toBe(403)
    expectNothingPrivate(await (await api.get('/decks', [DEV_PLAY_CODE])).text())
    expect((await api.get(`/decks/${friends.id}/cards`, [DEV_PLAY_CODE])).status).toBe(404)
  })
})

describe('a private deck with a good code', () => {
  it('is listed with the code\'s role, and its cards are returned, with a play code', async () => {
    const api = await setup()
    const { code } = await api.play(secretDeck.id)
    const body = (await (await api.get('/decks', [code])).json()) as DeckListJson
    expect(body.decks).toContainEqual({ ...pick(secretDeck), role: 'play' })
    expect(body.invalidCodes).toEqual([])
    expect(body.limited).toBeUndefined()
    // The public decks are there too, and still without a role.
    expect(body.decks).toContainEqual({ id: 'historie', name: 'Historie', visibility: 'public', kind: 'history' })
    expectNothingPrivate(JSON.stringify(body), [otherSecretDeck, friends])

    const cards = await api.get(`/decks/${secretDeck.id}/cards`, [code])
    expect(cards.status).toBe(200)
    expect(await cards.json()).toEqual({ cards: secretDeck.cards })
  })

  it('takes the code in any case, with dashes, spaces and line breaks', async () => {
    const api = await setup()
    const { code } = await api.play(secretDeck.id)
    const messy = ` ${code.toUpperCase().replace('-', ' - ')}\n`
    expect((await api.check(messy)).status).toBe(200)
    expect(await deckIds(await api.get('/decks', [normalizeCode(messy)]))).toContain(secretDeck.id)
  })

  it('is opened, with every other deck, by the master edit code', async () => {
    const api = await setup()
    const { code } = await createCode(api.db, testPepper, { role: 'edit', all: true })
    const body = (await (await api.get('/decks', [code])).json()) as DeckListJson
    expect(body.decks.map((deck) => [deck.id, deck.role])).toEqual([
      ['historie', 'edit'],
      ['annen-stokk', 'edit'],
      ['familien-testesen', 'edit'],
      ['hemmelig-stokk', 'edit'],
      ['vennegjengen-testesen', 'edit'],
    ])
    for (const deck of privateDecks) {
      expect((await api.get(`/decks/${deck.id}/cards`, [code])).status, deck.id).toBe(200)
    }
  })

  it('can be one of several decks one code opens', async () => {
    const api = await setup()
    const { code } = await createCode(api.db, testPepper, { role: 'play', decks: [secretDeck.id, otherSecretDeck.id] })
    const ids = await deckIds(await api.get('/decks', [code]))
    expect(ids).toEqual(expect.arrayContaining([secretDeck.id, otherSecretDeck.id]))
    expect(ids).not.toContain(friends.id)
    const check = (await (await api.check(code)).json()) as CodeCheckJson
    expect(check).toEqual({
      role: 'play',
      decks: [
        { ...pick(otherSecretDeck), role: 'play' },
        { ...pick(secretDeck), role: 'play' },
      ],
    })
  })

  it('gets the stronger role when a play and an edit code both cover it, and each code adds its decks', async () => {
    const api = await setup()
    const play = await createCode(api.db, testPepper, { role: 'play', decks: [secretDeck.id, otherSecretDeck.id] })
    const edit = await createCode(api.db, testPepper, { role: 'edit', decks: [secretDeck.id] })
    const friendsCode = await api.play(friends.id)
    const body = (await (await api.get('/decks', [play.code, edit.code, friendsCode.code])).json()) as DeckListJson
    const roles = Object.fromEntries(body.decks.map((deck) => [deck.id, deck.role ?? null]))
    expect(roles).toEqual({
      historie: null,
      'familien-testesen': null,
      [secretDeck.id]: 'edit',
      [otherSecretDeck.id]: 'play',
      [friends.id]: 'play',
    })
  })

  it('says which of the codes sent open nothing, so the device can forget them', async () => {
    const api = await setup()
    const good = await api.play(secretDeck.id)
    const gone = await api.play(otherSecretDeck.id)
    await revokeCode(api.db, gone.id)
    const body = (await (await api.get('/decks', [good.code, gone.code, 'aldri-gitt'])).json()) as DeckListJson
    expect(body.invalidCodes).toEqual([normalizeCode(gone.code), 'aldrigitt'])
    expect(body.decks.map((deck) => deck.id)).toContain(secretDeck.id)
    expect(body.decks.map((deck) => deck.id)).not.toContain(otherSecretDeck.id)
  })

  it('is closed to the old code and open to the new one after the code is replaced', async () => {
    const api = await setup()
    const old = await api.play(secretDeck.id)
    const replaced = await replaceCode(api.db, testPepper, old.id)
    expect((await api.check(old.code)).status).toBe(403)
    expect((await api.get(`/decks/${secretDeck.id}/cards`, [old.code])).status).toBe(404)
    expect((await api.get(`/decks/${secretDeck.id}/cards`, [replaced.code])).status).toBe(200)
  })
})

describe('POST /codes/check', () => {
  it('says what a good code opens and its role', async () => {
    const api = await setup()
    const { code } = await createCode(api.db, testPepper, { role: 'edit', decks: [secretDeck.id] })
    const response = await api.check(code)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ role: 'edit', decks: [{ ...pick(secretDeck), role: 'edit' }] })
  })

  it('answers a wrong code with 403 and nothing more', async () => {
    const api = await setup()
    for (const code of ['feil', '', '!!!', 'x'.repeat(150)]) {
      const response = await api.check(code)
      expect(response.status, code).toBe(403)
      expect(await response.json()).toEqual({ error: 'invalid_code' })
    }
  })

  it('refuses a body with no code in it', async () => {
    const api = await setup()
    for (const body of ['nei', '{}', '{"code":5}', JSON.stringify({ code: 'x'.repeat(1000) })]) {
      const response = await api.app.request('/codes/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      })
      expect(response.status, body).toBe(400)
      expect(await response.json()).toEqual({ error: 'bad_request' })
    }
  })
})

describe('the codes header', () => {
  it('takes up to 20 codes and refuses more', async () => {
    const api = await setup()
    const many = Array.from({ length: MAX_CODES + 1 }, (_, i) => `kode${i}`)
    expect((await api.get('/decks', many)).status).toBe(400)
    expect((await api.get('/decks', many.slice(0, MAX_CODES))).status).toBe(200)
  })

  it('is not needed for a public deck, and codes sent with one are not checked or counted', async () => {
    const limit = { limit: 2, windowMs: 60_000 }
    const api = await setup({ attempts: limit })
    for (let i = 0; i < 5; i++) {
      expect((await api.get('/decks/historie/cards', ['feil1', 'feil2'])).status).toBe(200)
    }
    expect((await api.check('feil')).status).toBe(403)
  })

  it('never makes an answer cacheable', async () => {
    const api = await setup()
    for (const path of ['/decks', '/decks/historie/cards', '/decks/finnes-ikke/cards']) {
      expect((await api.get(path)).headers.get('cache-control'), path).toBe('no-store')
    }
    expect((await api.check('feil')).headers.get('cache-control')).toBe('no-store')
  })
})

describe('the stored codes', () => {
  it('are keyed hashes: not the code, not a plain hash of it, and not usable without the pepper', async () => {
    const api = await setup()
    const { code } = await api.play(secretDeck.id)
    const master = await createCode(api.db, testPepper, { role: 'edit', all: true })
    const rows = await api.db.all<Record<string, unknown>>('SELECT * FROM codes')
    const dump = JSON.stringify(rows) + JSON.stringify(await api.db.all('SELECT * FROM code_decks'))
    for (const secret of [code, master.code]) {
      const normal = normalizeCode(secret)
      for (const form of [secret, normal, secret.toUpperCase()]) expect(dump).not.toContain(form)
      expect(dump).not.toContain(createHash('sha256').update(normal).digest('hex'))
      expect(dump).not.toContain(createHash('sha256').update(secret).digest('hex'))
      expect(rows.map((row) => row.hash)).toContain(await codeHash(testPepper, normal))
      expect(rows.map((row) => row.hash)).not.toContain(await codeHash('another pepper', normal))
    }
    for (const row of rows) expect(row.hash).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('the rate limit', () => {
  const limit = { limit: 3, windowMs: 60_000 }

  function clock(start = 1_000_000) {
    let time = start
    return { now: () => time, pass: (ms: number) => (time += ms) }
  }

  it('is ten failed codes in fifteen minutes by default', () => {
    expect(DEFAULT_ATTEMPT_LIMIT).toEqual({ limit: 10, windowMs: 15 * 60 * 1000 })
  })

  it('answers 429 once a client has made too many failed attempts, and checks no code meanwhile', async () => {
    const time = clock()
    const api = await setup({ attempts: limit, now: time.now })
    const { code } = await api.play(secretDeck.id)
    for (let i = 0; i < limit.limit; i++) expect((await api.check(`feil${i}`)).status).toBe(403)

    // Locked out: not even a good code is checked, so a guess cannot be told from a miss.
    const blocked = await api.check(code)
    expect(blocked.status).toBe(429)
    expect(await blocked.json()).toEqual({ error: 'too_many_attempts' })
    expect(Number(blocked.headers.get('retry-after'))).toBe(60)
    expect((await api.get(`/decks/${secretDeck.id}/cards`, [code])).status).toBe(429)
    // An unknown deck gets the same 429, so the lockout gives nothing away either.
    expect((await api.get('/decks/finnes-ikke/cards', [code])).status).toBe(429)

    // The deck list still works, with the public decks, and says the codes were not checked.
    const list = await api.get('/decks', [code])
    expect(list.status).toBe(200)
    const body = (await list.json()) as DeckListJson
    expect(body).toMatchObject({ limited: true })
    expect(body.invalidCodes).toBeUndefined()
    expect(body.decks.map((deck) => deck.id)).toEqual(['historie', 'familien-testesen'])

    // Requests with no codes are never limited.
    expect((await api.get('/decks')).status).toBe(200)
    expect((await api.get('/decks/historie/cards')).status).toBe(200)
  })

  it('counts every wrong code in a request, so a request full of guesses is no way around it', async () => {
    const api = await setup({ attempts: limit })
    const { code } = await api.play(secretDeck.id)
    await api.get('/decks', ['feil1', 'feil2', 'feil3'])
    expect((await api.check(code)).status).toBe(429)
  })

  it('starts over when the window has run out', async () => {
    const time = clock()
    const api = await setup({ attempts: limit, now: time.now })
    const { code } = await api.play(secretDeck.id)
    for (let i = 0; i < limit.limit; i++) await api.check('feil')
    expect((await api.check(code)).status).toBe(429)
    time.pass(limit.windowMs - 1)
    expect((await api.check(code)).status).toBe(429)
    time.pass(1)
    expect((await api.check(code)).status).toBe(200)
    // A fresh window: the full number of tries again.
    for (let i = 0; i < limit.limit; i++) expect((await api.check('feil')).status).toBe(403)
    expect((await api.check('feil')).status).toBe(429)
  })

  it('never locks out a device that sends its good codes with every request', async () => {
    const api = await setup({ attempts: limit })
    const { code } = await api.play(secretDeck.id)
    const other = await api.play(otherSecretDeck.id)
    for (let i = 0; i < 50; i++) {
      expect(await deckIds(await api.get('/decks', [code, other.code]))).toContain(secretDeck.id)
      expect((await api.get(`/decks/${secretDeck.id}/cards`, [code, other.code])).status).toBe(200)
    }
    expect((await api.check(code)).status).toBe(200)
    // One revoked code among them costs one failure, once: the device forgets it after the answer.
    await revokeCode(api.db, other.id)
    const body = (await (await api.get('/decks', [code, other.code])).json()) as DeckListJson
    expect(body.invalidCodes).toEqual([normalizeCode(other.code)])
    for (let i = 0; i < 50; i++) expect(await deckIds(await api.get('/decks', [code]))).toContain(secretDeck.id)
    expect((await api.check(code)).status).toBe(200)
  })

  it('keeps clients apart: one client\'s failures do not lock out another', async () => {
    const api = await setup({ attempts: limit })
    const { code } = await api.play(secretDeck.id)
    for (let i = 0; i < limit.limit; i++) await api.check('feil', '198.51.100.7')
    expect((await api.check(code, '198.51.100.7')).status).toBe(429)
    expect((await api.check(code, '203.0.113.1')).status).toBe(200)
  })

  it('stores no client addresses, only keyed hashes of them, and lives in the database', async () => {
    const api = await setup({ attempts: limit })
    await api.check('feil', '198.51.100.7')
    const rows = await api.db.all<{ client: string; failures: number }>('SELECT client, failures FROM code_attempts')
    expect(rows).toHaveLength(1)
    expect(rows[0]?.failures).toBe(1)
    expect(rows[0]?.client).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(rows)).not.toContain('198.51.100.7')
  })

  it('holds across two copies of the API over the same database, as on a host that runs many', async () => {
    const api = await setup({ attempts: limit })
    const { code } = await api.play(secretDeck.id)
    for (let i = 0; i < limit.limit; i++) await api.check('feil')
    const { createApp } = await import('./app.ts')
    const second = createApp({ db: api.db, origins: [], pepper: testPepper, ipHeader: testIpHeader, attempts: limit })
    const response = await second.request('/codes/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [testIpHeader]: '203.0.113.1' },
      body: JSON.stringify({ code }),
    })
    expect(response.status).toBe(429)
  })

  it('uses the address of the connection when no proxy header is set', async () => {
    const addresses: string[] = []
    const api = await setup({
      attempts: limit,
      ipHeader: null,
      clientAddress: () => {
        addresses.push('192.0.2.9')
        return '192.0.2.9'
      },
    })
    // The test header is ignored now: it could be set by anyone.
    for (let i = 0; i < limit.limit; i++) await api.check('feil', `10.0.0.${i}`)
    expect((await api.check('feil', '10.0.0.99')).status).toBe(429)
    expect(addresses.length).toBeGreaterThan(0)
  })
})

describe('the test code from the seed', () => {
  it('opens the private fixture deck with the dev pepper, and is stored once however often the seed runs', async () => {
    const api = await setup()
    expect(await seedDevCode(api.db, DEV_PEPPER)).toBe(true)
    expect(await seedDevCode(api.db, DEV_PEPPER)).toBe(true)
    expect(await api.db.all('SELECT id FROM codes')).toHaveLength(1)
    const check = (await (await api.check(DEV_PLAY_CODE)).json()) as CodeCheckJson
    expect(check.decks.map((deck) => deck.id)).toEqual([friends.id])
  })

  it('is not stored at all with another pepper', async () => {
    const api = await setup()
    expect(await seedDevCode(api.db, 'a-real-pepper-that-is-long-enough-for-the-server')).toBe(false)
    expect(await api.db.all('SELECT id FROM codes')).toEqual([])
  })
})

function pick(deck: { id: string; name: string; visibility: string; kind: string }) {
  const { id, name, visibility, kind } = deck
  return { id, name, visibility, kind }
}
