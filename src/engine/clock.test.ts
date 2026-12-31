import { expect, it } from 'vitest'
import { fitLength, guessGrids, nextBoundary, positionAt } from './clock.ts'

const grid = { bpm: 120, beatsPerBar: 4, bars: 4 }

it('finds the next boundary', () => {
  expect(nextBoundary(grid, 1, 4.2, 'now')).toBe(4.2)
  expect(nextBoundary(grid, 1, 4.2, 'beat')).toBe(4.5)
  expect(nextBoundary(grid, 1, 4.2, 'bar')).toBe(5)
  expect(nextBoundary(grid, 1, 4.2, 'loop')).toBe(9)
})

it('a boundary itself counts, also with rounding errors', () => {
  expect(nextBoundary(grid, 0.1, 0.1 + 2, 'bar')).toBeCloseTo(2.1)
  const odd = { bpm: 133, beatsPerBar: 3, bars: 8 }
  const at = nextBoundary(odd, 0.1, 1000, 'bar')
  expect(nextBoundary(odd, 0.1, at, 'bar')).toBeCloseTo(at, 9)
})

it('before the music starts it is the start', () => {
  expect(nextBoundary(grid, 5, 1, 'bar')).toBe(5)
  expect(positionAt(grid, 5, 1)).toMatchObject({ bar: 0, beat: 0, phase: 0, loop: 0 })
})

it('tells the position', () => {
  expect(positionAt(grid, 0, 11.25)).toMatchObject({ bar: 1, beat: 2, loop: 1 })
  expect(positionAt(grid, 0, 11.25).phase).toBeCloseTo(0.5)
})

it('fits audio to whole bars', () => {
  expect(fitLength(grid, 64)).toEqual({ bars: 32, seconds: 64, offBy: 0, hasTail: false })
  expect(fitLength(grid, 0.1).bars).toBe(1)
  expect(fitLength(grid, 7.9).offBy).toBeCloseTo(-0.1)
  // What comes after whole bars is a tail, but not a few samples too many.
  expect(fitLength(grid, 9.2)).toMatchObject({ bars: 4, hasTail: true })
  expect(fitLength(grid, 8.01)).toMatchObject({ bars: 4, hasTail: false })
  // The tail is longer than a bar here.
  expect(fitLength(grid, 10.6)).toMatchObject({ bars: 4, hasTail: true })
  expect(fitLength(grid, 10)).toMatchObject({ bars: 5, hasTail: false })
  expect(fitLength(grid, 13, 4)).toMatchObject({ bars: 4, seconds: 8, hasTail: true })
})

it('guesses the BPM from the lengths', () => {
  expect(guessGrids([8], 4)[0]).toEqual({ bpm: 120, bars: 4 })
  expect(guessGrids([64, 2, 16], 4)[0]).toEqual({ bpm: 120, bars: 32 })
  expect(guessGrids([(32 * 60) / 90], 4)[0]).toEqual({ bpm: 90, bars: 8 })
  expect(guessGrids([(24 * 60) / 100], 3)[0]).toEqual({ bpm: 100, bars: 8 })
})

it('guesses a whole BPM for files that are some milliseconds off', () => {
  expect(guessGrids([7.99, 16.01], 4)[0]).toEqual({ bpm: 120, bars: 8 })
})

it('offers other BPMs too, and only those that fit every file', () => {
  const guesses = guessGrids([8, 12], 4)
  expect(guesses).toContainEqual({ bpm: 120, bars: 6 })
  for (const { bpm } of guesses) {
    for (const duration of [8, 12]) expect(Math.abs(fitLength({ bpm, beatsPerBar: 4 }, duration).offBy)).toBeLessThanOrEqual(0.02)
  }
})

it('guesses nothing where nothing fits', () => {
  expect(guessGrids([], 4)).toEqual([])
  expect(guessGrids([0], 4)).toEqual([])
  expect(guessGrids([1, 1.37], 4)).toEqual([])
})
