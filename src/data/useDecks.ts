import { useCallback, useEffect, useState } from 'react'
import { normalizeCode } from '../../api/src/types.ts'
import { publicFixtureDecks } from '../fixtures/cards.ts'
import type { Deck } from '../ui/setup.ts'
import { checkCode, fetchDecks } from './api.ts'
import { addCode, forgetCodes, readCodes, type CodeStore } from './codes.ts'

/** How long to wait for the API before saying it cannot be reached. */
export const API_TIMEOUT_MS = 15_000

export type DecksState =
  | { status: 'loading' }
  | { status: 'ready'; decks: readonly Deck[] }
  | { status: 'failed' }

/** What came of a code typed or pasted into the code field. */
export type CodeOutcome =
  /** The code is good and now remembered. These decks are on their way to the start screen. */
  | { status: 'opened'; deckIds: string[] }
  | { status: 'wrong' }
  /** Too many wrong codes from here lately. */
  | { status: 'limited' }
  /** The API could not be reached. */
  | { status: 'failed' }
  /** There is no API to check codes: the client plays the bundled decks. */
  | { status: 'no-server' }
  /** Nothing that could be a code was given. */
  | { status: 'empty' }

type Outcome = { decks: readonly Deck[] } | { failed: true }

/** With no API, only the public fixture decks: a client cannot check codes on its own. */
const fixture: DecksState = { status: 'ready', decks: publicFixtureDecks }

/**
 * The decks to offer on the start screen. With an API address, they are fetched from the API with
 * the codes the device holds, once, again on `retry` after a failure, and again when a code is
 * entered. With none (null), they are the public fixture decks, at once.
 *
 * While decks are fetched again, the ones already fetched stay on screen.
 */
export function useDecks(
  apiUrl: string | null,
  store: CodeStore | null,
): { state: DecksState; retry: () => void; enterCode: (code: string) => Promise<CodeOutcome> } {
  const [attempt, setAttempt] = useState(0)
  /** What the fetch for an attempt ended with. A newer attempt is loading until its own ends. */
  const [ended, setEnded] = useState<{ attempt: number; outcome: Outcome } | null>(null)

  useEffect(() => {
    if (apiUrl === null) return
    let current = true
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS)
    const end = (outcome: Outcome) => {
      if (current) setEnded({ attempt, outcome })
    }
    fetchDecks(apiUrl, { codes: readCodes(store), signal: controller.signal })
      .then(({ decks, invalidCodes }) => {
        if (!current) return
        // Revoked or replaced: forget them quietly, so they are not sent again.
        forgetCodes(store, invalidCodes)
        end({ decks })
      })
      .catch((error: unknown) => {
        // A fetch stopped because the screen moved on is not a failure.
        if (!current) return
        console.warn('Could not fetch the decks', error)
        end({ failed: true })
      })
      .finally(() => clearTimeout(timer))
    return () => {
      current = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [apiUrl, attempt, store])

  const retry = useCallback(() => setAttempt((count) => count + 1), [])

  const enterCode = useCallback(
    async (text: string): Promise<CodeOutcome> => {
      const code = normalizeCode(text)
      if (code === '') return { status: 'empty' }
      if (apiUrl === null) return { status: 'no-server' }
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS)
      try {
        const check = await checkCode(apiUrl, code, { signal: controller.signal })
        if (check.status === 'invalid') return { status: 'wrong' }
        if (check.status === 'limited') return { status: 'limited' }
        addCode(store, code)
        setAttempt((count) => count + 1)
        return { status: 'opened', deckIds: check.decks.map((deck) => deck.id) }
      } catch (error) {
        console.warn('Could not check the code', error)
        return { status: 'failed' }
      } finally {
        clearTimeout(timer)
      }
    },
    [apiUrl, store],
  )

  if (apiUrl === null) return { state: fixture, retry, enterCode }
  if (ended === null) return { state: { status: 'loading' }, retry, enterCode }
  const { outcome } = ended
  if (ended.attempt !== attempt) {
    // Fetching again: keep showing the decks from before, if there were any.
    return { state: 'decks' in outcome ? { status: 'ready', decks: outcome.decks } : { status: 'loading' }, retry, enterCode }
  }
  return { state: 'decks' in outcome ? { status: 'ready', decks: outcome.decks } : { status: 'failed' }, retry, enterCode }
}
