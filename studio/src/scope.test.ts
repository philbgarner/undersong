import { expect, it } from 'vitest'
import { steadyStart } from './scope.ts'

/** 100 samples long, and it crosses zero more than once in each round. */
const wave = (shift: number) => Float32Array.from({ length: 3000 }, (_, i) => {
  const at = (2 * Math.PI * (i + shift)) / 100
  return 0.5 * Math.sin(at) + 0.45 * Math.sin(3 * at + 1)
})

it('begins at the same place of the wave each time', () => {
  const first = wave(0)
  let start = steadyStart(first, 600, null)
  let last = first.slice(start, start + 600)
  for (const shift of [13, 31, 58, 77]) {
    const next = wave(shift)
    start = steadyStart(next, 600, last)
    const picture = next.slice(start, start + 600)
    expect(Math.max(...picture.map((one, i) => Math.abs(one - last[i]!)))).toBeLessThan(1e-4)
    last = picture
  }
})

it('shows silence and short sounds too', () => {
  expect(steadyStart(new Float32Array(1000), 200, null)).toBe(800)
  expect(steadyStart(new Float32Array(100), 200, null)).toBe(0)
})
