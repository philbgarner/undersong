import { expect, it } from 'vitest'
import { clickTrack } from './click.ts'

const RATE = 8000
/** A beat is 4000 samples. */
const grid = { bpm: 120, beatsPerBar: 4 }
const loud = (track: Float32Array, from: number, to: number) => track.slice(from, to).reduce((most, one) => Math.max(most, Math.abs(one)), 0)
/** How often it goes through 0 in its first 10 ms: more for a higher sound. */
const waves = (track: Float32Array, at: number) => track.slice(at + 1, at + 80).filter((one, i, all) => i > 0 && one > 0 !== all[i - 1]! > 0).length

it('clicks on every beat, higher on the first of a bar', () => {
  const track = clickTrack(grid, 0, 4, RATE)
  expect(track.length).toBe(16000)
  for (const beat of [0, 1, 2, 3]) {
    expect(loud(track, beat * 4000, beat * 4000 + 100)).toBeGreaterThan(0.3)
    expect(loud(track, beat * 4000 + 400, beat * 4000 + 4000)).toBe(0)
  }
  expect(waves(track, 0)).toBeGreaterThan(waves(track, 4000))
  expect(waves(track, 8000)).toBe(waves(track, 4000))
})

it('counts in to a beat in the middle of a bar, and between two beats', () => {
  // The beats -3, -2, -1 and 0, of which the last begins a bar.
  const middle = clickTrack(grid, -3, 1, RATE)
  expect(waves(middle, 12000)).toBeGreaterThan(waves(middle, 0))
  const between = clickTrack(grid, 0.5, 2.5, RATE)
  expect([loud(between, 0, 1900), loud(between, 2000, 2100), loud(between, 6000, 6100)].map((one) => one > 0.3)).toEqual([false, true, true])
})
