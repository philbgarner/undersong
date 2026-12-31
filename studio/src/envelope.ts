// The volume of a note over time, as a curve. Times go by ratios, so that short ones have room too.
import { INSTRUMENT_RANGES } from '../../src/synth/index.ts'
import type { Envelope } from './sound.ts'
import { placeOf } from './turning.ts'

/** Of the width: how long a note is held after its fall. */
const HOLD = 0.1

/** Where its parts end, and how loud it is there. All from 0 to 1. */
export function envelopeLevel(envelope: Envelope) {
  const { sustain } = envelope
  const wide = (key: 'attack' | 'decay' | 'release') => (placeOf({ ...INSTRUMENT_RANGES[key], step: 0, byRatio: true }, envelope[key]) * (1 - HOLD)) / 3
  const top = wide('attack')
  const fallen = top + wide('decay')
  const held = fallen + HOLD
  const end = held + wide('release')
  const fall = (part: number) => sustain + (1 - sustain) * Math.exp(-5 * part)
  const level = (at: number): number => {
    if (at < top) return at / top
    if (at < fallen) return fall((at - top) / (fallen - top))
    if (at <= held) return fall(1)
    return at < end ? fall(1) * (1 - (at - held) / (end - held)) ** 2 : 0
  }
  return { points: { top, fallen, held, end }, level }
}
