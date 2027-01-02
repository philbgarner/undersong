import { describe, expect, it } from 'vitest'
import { DEFAULT_ECHO, DEFAULT_REVERB, echoKey, echoSeconds, filter, reverb, reverbImpulse } from './effects.ts'

const RATE = 48_000
const energy = (side: Float32Array) => side.reduce((sum, value) => sum + value * value, 0)
/** The part of it that is above this, from one time to another. */
const highs = (side: Float32Array, from: number, to: number) => {
  const part = side.slice(from * RATE, to * RATE)
  return energy(filter(part, RATE, 'lowCut', 5000)) / energy(part)
}

describe('the brightness of a reverb', () => {
  const room = { seconds: 2, size: 1 }
  const open = reverbImpulse(RATE, { ...room, highCut: 20_000 })[0]
  const dark = reverbImpulse(RATE, { ...room, highCut: 1000 })[0]

  it('is a low-pass after it: the same room, filtered', () => {
    const filtered = filter(open, RATE, 'highCut', 1000)
    dark.forEach((value, i) => value === filtered[i] || expect(value).toBeCloseTo(filtered[i]!, 6))
    expect(energy(dark)).toBeLessThan(energy(open))
  })

  it('stays about the same while it dies away', () => {
    expect(highs(open, 0.9, 1.3) / highs(open, 0.1, 0.5)).toBeGreaterThan(0.4)
    expect(highs(dark, 0.9, 1.3)).toBeLessThan(0.01)
  })

  it('is the same for a sound as in its impulse', () => {
    const click = new Float32Array(RATE)
    click[0] = 1
    const [left] = reverb(click, RATE, { ...room, highCut: 1000 })
    left.forEach((value, i) => Math.abs(value - dark[i]!) < 1e-6 || expect(value).toBeCloseTo(dark[i]!, 6))
  })
})

it('an echo goes by the beat, or by its own time', () => {
  expect(echoSeconds({ beats: 0.5 }, 0.5)).toBe(0.25)
  expect(echoSeconds({ beats: 0.5, seconds: 0.002 }, 0.5)).toBe(0.002)
  expect(echoKey({ ...DEFAULT_ECHO, seconds: 0.75 })).not.toBe(echoKey({ ...DEFAULT_ECHO, beats: 0.75 }))
  expect(DEFAULT_REVERB.highCut).toBeGreaterThan(1000)
})
