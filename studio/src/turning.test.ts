import { describe, expect, it } from 'vitest'
import { INSTRUMENT_RANGES } from '../../src/synth/index.ts'
import { envelopeLevel } from './envelope.ts'
import { SETTINGS, type NumberKey } from './sound.ts'
import { angleAt, notchSteps, placeOf, stepped, travelOf, valueAfter, valueAt, type Turn } from './turning.ts'

const tune: Turn = { min: -24, max: 24, step: 1 }
const cutoff: Turn = { min: 60, max: 18_000, step: 0.005, byRatio: true }
const share: Turn = { min: 0, max: 1, step: 0.01 }

describe('a knob', () => {
  it('points up in the middle', () => {
    expect([0, 0.5, 1].map(angleAt)).toEqual([-135, 0, 135])
    expect(angleAt(placeOf(tune, 0))).toBe(0)
  })

  it('goes by ratio for frequencies, and in steps for the rest', () => {
    expect(valueAt(cutoff, 0.5)).toBe(1040)
    expect(valueAt(tune, 0.7)).toBe(10)
    expect(valueAt(share, 0.333)).toBe(0.33)
    expect(valueAt(share, 0.3333, true)).toBe(0.333)
    expect([valueAt(cutoff, -1), valueAt(cutoff, 2)]).toEqual([60, 18_000])
  })

  it('rests at zero where it has two sides', () => {
    const around = [0.45, 0.47, 0.5, 0.53, 0.56].map((travel) => valueAfter(tune, travel))
    expect(around).toEqual([-1, 0, 0, 0, 1])
    expect(valueAfter(share, 0.03)).toBe(0.03)
  })

  it('goes on from where it is', () => {
    for (let value = -24; value <= 24; value++) expect(valueAfter(tune, travelOf(tune, value))).toBe(value)
  })

  it('always moves by a step, but not past its ends', () => {
    for (const key of Object.keys(SETTINGS) as NumberKey[]) {
      const turn = { ...SETTINGS[key], ...INSTRUMENT_RANGES[key] }
      for (const isFine of [false, true]) {
        for (const place of [0, 0.2, 0.5, 0.9]) {
          const value = valueAt(turn, place, isFine)
          expect(stepped(turn, value, 1, isFine), `${key} up from ${value}`).toBeGreaterThan(value)
        }
        expect(stepped(turn, turn.max, 1, isFine)).toBe(turn.max)
        expect(stepped(turn, turn.min, -1, isFine)).toBe(turn.min)
      }
    }
  })

  it('crosses its whole range in a few turns of the wheel', () => {
    expect([notchSteps(tune), notchSteps(share), notchSteps(cutoff)]).toEqual([1, 2, 4])
  })
})

it('draws an envelope from silence to its loudest, down to where it stays, and to silence', () => {
  const envelope = { attack: 0.1, decay: 0.5, sustain: 0.5, release: 0.4 }
  const { points, level } = envelopeLevel(envelope)
  expect(level(0)).toBe(0)
  expect(level(points.top)).toBeCloseTo(1)
  expect(level((points.fallen + points.held) / 2)).toBeCloseTo(0.5, 1)
  expect(level(points.end)).toBe(0)
  expect(points.end).toBeLessThanOrEqual(1)
})
