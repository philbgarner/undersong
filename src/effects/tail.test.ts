import { expect, it } from 'vitest'
import { tailRing } from './tail.ts'

const tone = (length: number, value = (i: number) => Math.sin(i / 7)) => Float32Array.from({ length }, (_, i) => value(i))

it('gives what comes after the loop, also when that is longer than it', () => {
  const ring = tailRing([tone(250, (i) => (i < 100 ? 0.5 : i < 200 ? 0.2 : 0.1))], 100)!
  expect([ring[0]!.length, ring[0]![10], ring[0]![60]].map((one) => Math.round(one! * 10) / 10)).toEqual([100, 0.3, 0.2])
  expect(tailRing([tone(150, (i) => (i < 100 ? 0.5 : 0))], 100)).toBeNull()
})

it('is not taken in by a loop that only begins again, as Firefox reads an ogg file', () => {
  const loop = tone(1000)
  const lossy = tone(1060, (i) => loop[i % 1000]! + 0.05 * Math.sin(i))
  expect(tailRing([lossy], 1000)).toBeNull()
  // A short release is something else.
  expect(tailRing([tone(1060, (i) => (i < 1000 ? loop[i]! : Math.sin(i / 7) * (1 - (i - 1000) / 60)))], 1000)).not.toBeNull()
})
