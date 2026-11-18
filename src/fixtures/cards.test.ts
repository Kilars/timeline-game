import { describe, expect, it } from 'vitest'
// A test only: the fixture follows the same rule as the history import.
// eslint-disable-next-line no-restricted-imports
import { revealsDate } from '../../api/src/wikidata.ts'
import { createGame } from '../game/index.ts'
import { fixtureCards, fixtureDecks, publicFixtureDecks } from './cards.ts'

describe('the fixture deck', () => {
  const history = fixtureCards.filter((card) => card.pool === 'history')
  const personal = fixtureCards.filter((card) => card.pool === 'personal')

  it('has about 40 history cards, 12 family cards and 8 cards from the friends', () => {
    expect(history.length).toBeGreaterThanOrEqual(38)
    expect(history.length).toBeLessThanOrEqual(46)
    expect(fixtureDecks.map((deck) => deck.cards.length).slice(1)).toEqual([12, 8])
    expect(personal.length).toBe(20)
  })

  it('is accepted by the rules', () => {
    expect(() => createGame(fixtureCards, { seed: 1 })).not.toThrow()
  })

  it('has unique ids and unique titles', () => {
    // The end-to-end helper finds a card on screen by its title.
    expect(new Set(fixtureCards.map((card) => card.id)).size).toBe(fixtureCards.length)
    expect(new Set(fixtureCards.map((card) => card.title)).size).toBe(fixtureCards.length)
  })

  it('keeps titles within 60 characters and gives every card a reveal line', () => {
    for (const card of fixtureCards) {
      expect(card.title.length, card.id).toBeLessThanOrEqual(60)
      expect(card.title.length, card.id).toBeGreaterThan(0)
      expect(card.reveal, card.id).toBeTruthy()
      expect(card.reveal, card.id).not.toContain('\n')
    }
  })

  it('gives every history card a description that keeps the date hidden, and some personal cards none', () => {
    for (const card of history) {
      expect(card.description, card.id).toBeTruthy()
      expect(revealsDate(card.description ?? ''), card.description).toBe(false)
    }
    expect(personal.some((card) => card.description === undefined)).toBe(true)
    expect(personal.some((card) => card.description !== undefined)).toBe(true)
  })

  it('has cards before year 1 and at least two pairs that share a year', () => {
    expect(history.filter((card) => card.year < 0).length).toBeGreaterThanOrEqual(3)
    const perYear = new Map<number, number>()
    for (const card of fixtureCards) perYear.set(card.year, (perYear.get(card.year) ?? 0) + 1)
    const sharedYears = [...perYear.values()].filter((count) => count >= 2)
    expect(sharedYears.length).toBeGreaterThanOrEqual(2)
  })

  it('uses only the obviously fictional Testesen family and friends for personal cards', () => {
    for (const card of personal) expect(card.title, card.id).toContain('Testesen')
  })

  it('comes as a public history deck, a public fictional family and a private fictional circle of friends', () => {
    expect(fixtureDecks.map((deck) => [deck.id, deck.kind, deck.visibility])).toEqual([
      ['historie', 'history', 'public'],
      ['familien-testesen', 'personal', 'public'],
      ['vennegjengen-testesen', 'personal', 'private'],
    ])
    expect(publicFixtureDecks.map((deck) => deck.id)).toEqual(['historie', 'familien-testesen'])
    for (const deck of fixtureDecks) {
      for (const card of deck.cards) expect(card.pool, card.id).toBe(deck.kind)
    }
    expect(fixtureCards).toEqual(fixtureDecks.flatMap((deck) => deck.cards))
  })
})
