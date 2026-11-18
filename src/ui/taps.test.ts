import { describe, expect, it } from 'vitest'
import { SECRET_TAPS, TAP_GAP_MS, tapCounter } from './taps.ts'

const series = (counter: ReturnType<typeof tapCounter>, times: number[]) => times.map((t) => counter.tap(t))

describe('tapCounter', () => {
  it('opens on the fifth quick tap, and not before', () => {
    expect(SECRET_TAPS).toBe(5)
    expect(series(tapCounter(), [0, 200, 400, 600, 800])).toEqual([false, false, false, false, true])
  })

  it('does nothing for four taps', () => {
    expect(series(tapCounter(), [0, 100, 200, 300])).toEqual([false, false, false, false])
  })

  it('starts over after a pause longer than the gap', () => {
    const counter = tapCounter()
    expect(series(counter, [0, 100, 200, 300, 300 + TAP_GAP_MS + 1])).toEqual([false, false, false, false, false])
    // The tap after the pause was the first of a new series.
    const next = 300 + TAP_GAP_MS + 1
    expect(series(counter, [next + 100, next + 200, next + 300, next + 400])).toEqual([false, false, false, true])
  })

  it('counts a pause of exactly the gap as quick', () => {
    const gaps = [0, 1, 2, 3, 4].map((i) => i * TAP_GAP_MS)
    expect(series(tapCounter(), gaps)).toEqual([false, false, false, false, true])
  })

  it('never opens for slow taps', () => {
    const slow = Array.from({ length: 20 }, (_, i) => i * (TAP_GAP_MS + 100))
    expect(series(tapCounter(), slow).some(Boolean)).toBe(false)
  })

  it('starts over after opening, so the next series needs five taps again', () => {
    const counter = tapCounter()
    series(counter, [0, 1, 2, 3, 4])
    expect(series(counter, [5, 6, 7, 8, 9])).toEqual([false, false, false, false, true])
  })
})
