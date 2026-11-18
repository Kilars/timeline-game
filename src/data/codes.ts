// The codes this device has been given, remembered so that the decks they open stay on the start
// screen (P10). They are sent with every deck request; the server says which ones no longer open
// anything, and those are forgotten.
//
// Storage can be missing, full or blocked. Every access is wrapped, and a copy in memory keeps the
// codes for as long as the page is open.

import { MAX_CODES, normalizeCode } from '../../api/src/types.ts'

export type CodeStore = Pick<Storage, 'getItem' | 'setItem'>

export const CODES_KEY = 'tidslinje:koder'

/** The codes of this visit: what was read from storage or added since, less what was forgotten. */
let memory: string[] = []

/** Codes as stored: a list of non-empty normal-form codes, newest last, at most `MAX_CODES`. */
export function parseCodes(raw: string | null): string[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw ?? 'null')
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const codes = parsed.filter((code): code is string => typeof code === 'string').map(normalizeCode)
  return limit(codes)
}

function limit(codes: readonly string[]): string[] {
  const unique = [...new Set(codes.filter((code) => code !== ''))]
  return unique.slice(-MAX_CODES)
}

function readStored(store: CodeStore | null): string[] {
  try {
    return parseCodes(store?.getItem(CODES_KEY) ?? null)
  } catch {
    return []
  }
}

function write(store: CodeStore | null, codes: readonly string[]): void {
  memory = [...codes]
  try {
    store?.setItem(CODES_KEY, JSON.stringify(codes))
  } catch {
    // The copy in memory still holds them.
  }
}

/** The codes this device holds, in their normal form. */
export function readCodes(store: CodeStore | null): string[] {
  return limit([...readStored(store), ...memory])
}

/** Remembers a code. Returns every code now held. */
export function addCode(store: CodeStore | null, code: string): string[] {
  const normal = normalizeCode(code)
  const codes = limit([...readCodes(store).filter((held) => held !== normal), normal])
  write(store, codes)
  return codes
}

/** Forgets codes the server no longer knows. Returns every code still held. */
export function forgetCodes(store: CodeStore | null, codes: readonly string[]): string[] {
  if (codes.length === 0) return readCodes(store)
  const gone = new Set(codes.map(normalizeCode))
  const kept = readCodes(store).filter((code) => !gone.has(code))
  write(store, kept)
  return kept
}

/** Forgets the copy in memory. For tests. */
export function forgetMemory(): void {
  memory = []
}
