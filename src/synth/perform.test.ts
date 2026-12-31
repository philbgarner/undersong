import { expect, it } from 'vitest'
import { performedNote } from './index.ts'

const loop = { from: 0, to: 16 }

it('puts a key that was held on the nearest steps', () => {
  expect(performedNote(60, 3.9, 6.2, loop)).toEqual({ step: 4, length: 2, pitch: 60, volume: 1 })
  expect(performedNote(60, 4.4, 5.6, loop)).toMatchObject({ step: 4, length: 2 })
  // However short, it is a note.
  expect(performedNote(60, 4.1, 4.2, loop)).toMatchObject({ step: 4, length: 1 })
})

it('ends a note with the loop, and takes one that comes a little early for the next round', () => {
  expect(performedNote(60, 14, 21, loop)).toMatchObject({ step: 14, length: 2 })
  expect(performedNote(60, 15.7, 18.1, loop)).toMatchObject({ step: 0, length: 2 })
  expect(performedNote(60, -0.4, 1.8, loop)).toEqual({ step: 0, length: 2, pitch: 60, volume: 1 })
  expect(performedNote(60, 11.8, 13.9, { from: 8, to: 12 })).toMatchObject({ step: 8, length: 2 })
})
