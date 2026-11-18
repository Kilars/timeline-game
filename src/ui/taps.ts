// The hidden way to the code field (ADR 0003): five taps on the title, each soon after the one
// before. Nothing shows for the first four. A pause starts the count over.

/** Taps needed. */
export const SECRET_TAPS = 5

/** The longest pause between two taps that still counts them as one series, in milliseconds. */
export const TAP_GAP_MS = 1500

/** Counts taps. `tap` returns true on the tap that completes a series, and starts over. */
export function tapCounter(taps = SECRET_TAPS, gapMs = TAP_GAP_MS) {
  let count = 0
  let last = Number.NEGATIVE_INFINITY
  return {
    tap(now: number): boolean {
      count = now - last <= gapMs ? count + 1 : 1
      last = now
      if (count < taps) return false
      count = 0
      last = Number.NEGATIVE_INFINITY
      return true
    },
  }
}
