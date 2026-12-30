import { expect, it } from 'vitest'
import { fitLength, nextBoundary, positionAt } from './clock.ts'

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
  expect(fitLength(grid, 64)).toEqual({ bars: 32, seconds: 64, offBy: 0 })
  expect(fitLength(grid, 0.1).bars).toBe(1)
  expect(fitLength(grid, 7.9).offBy).toBeCloseTo(-0.1)
})
