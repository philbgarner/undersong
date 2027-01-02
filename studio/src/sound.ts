// The settings of an instrument as they are shown, and what else a UI needs to know of sounds.
import { INSTRUMENT_RANGES, PRESETS, type Instrument, type Pattern } from '../../src/synth/index.ts'

/** The volume of a soft note. */
export const SOFT = 0.5

export type NumberKey = keyof typeof INSTRUMENT_RANGES

export interface Setting {
  /** By itself, and as it is written under its knob. */
  name: string
  short: string
  /** Hearing goes by ratios, so times and frequencies do too. */
  byRatio: boolean
  /** Of the arrow keys. With `byRatio` a part of the whole way. */
  step: number
  format(value: number): string
}

export const percent = (value: number) => `${Math.round(value * 100)}%`
export const time = (value: number) => (value < 1 ? `${Math.round(value * 1000)} ms` : `${value.toFixed(1)} s`)
export const hertz = (value: number) => (value < 1000 ? `${Math.round(value)} Hz` : `${(value / 1000).toFixed(1)} kHz`)
const semitones = (value: number) => `${Math.round(value * 100) / 100} st`

const setting = (name: string, short: string, format: Setting['format'], step = 0.01): Setting => ({ name, short, format, step, byRatio: false })
const byRatio = (name: string, short: string, format: Setting['format']): Setting => ({ name, short, format, step: 0.005, byRatio: true })

export const SETTINGS: Readonly<Record<NumberKey, Setting>> = {
  second: setting('Sub', 'Sub', percent),
  interval: setting('Sub Tune', 'Sub Tune', semitones, 1),
  detune: setting('Detune', 'Detune', (value) => `${Math.round(value)} cents`, 1),
  metal: setting('Metal', 'Metal', percent),
  waves: setting('Tone', 'Tone', percent),
  noise: setting('Noise', 'Noise', percent),
  volume: setting('Volume', 'Vol', percent),
  attack: byRatio('Attack', 'A', time),
  decay: byRatio('Decay', 'D', time),
  sustain: setting('Sustain', 'S', percent),
  release: byRatio('Release', 'R', time),
  noiseAttack: byRatio('Noise Attack', 'A', time),
  noiseDecay: byRatio('Noise Decay', 'D', time),
  noiseSustain: setting('Noise Sustain', 'S', percent),
  noiseRelease: byRatio('Noise Release', 'R', time),
  cutoff: byRatio('LP Filter', 'LP', hertz),
  lowCut: byRatio('HP Filter', 'HP', hertz),
  resonance: setting('Filter Res', 'Res', percent),
  sweep: setting('Filter Env Amt', 'Env Amt', (value) => `${value.toFixed(1)} oct`, 0.1),
  sweepTime: byRatio('Filter Env Decay', 'Decay', time),
  drop: setting('Pitch Env Amt', 'Env Amt', semitones, 1),
  dropTime: byRatio('Pitch Env Decay', 'Decay', time),
  wobble: setting('Vibrato', 'Vibrato', semitones),
  wobbleRate: byRatio('Vibrato Speed', 'Speed', (value) => `${value.toFixed(1)} Hz`),
}

/** What each unit is of the value itself. */
const UNITS: Readonly<Record<string, number>> = { '%': 0.01, ms: 0.001, s: 1, hz: 1, khz: 1000, st: 1, cents: 1, oct: 1, x: 1 }
const TYPED = /^([+-]?(?:\d+[.,]?\d*|[.,]\d+))\s*([a-z%]*)$/i

/** The value somebody has typed, or null. Without a unit it is in that of `shown`, the text that was there. */
export function readValue(typed: string, shown: string): number | null {
  const [, digits, named] = TYPED.exec(typed.trim()) ?? []
  if (digits === undefined) return null
  const unit = named || TYPED.exec(shown.trim())?.[2] || 's'
  const size = UNITS[unit.toLowerCase()]
  return size === undefined ? null : Number(digits.replace(',', '.')) * size
}

/** The instrument as its preset has it. */
export function presetInstrument({ preset }: Pattern, drum: number): Instrument | undefined {
  const sound = PRESETS.find(({ id }) => id === preset)?.sound
  return sound?.drums?.[drum]?.instrument ?? sound?.instrument
}

/** The volume of a note over time, in four numbers. */
export type Envelope = Pick<Instrument, 'attack' | 'decay' | 'sustain' | 'release'>

/** What an envelope is of: the waves, or the noise. */
export type EnvelopeOf = 'waves' | 'noise'
export const ENVELOPE_KEYS = {
  waves: { attack: 'attack', decay: 'decay', sustain: 'sustain', release: 'release' },
  noise: { attack: 'noiseAttack', decay: 'noiseDecay', sustain: 'noiseSustain', release: 'noiseRelease' },
} as const satisfies Record<EnvelopeOf, Record<keyof Envelope, NumberKey>>
export const envelopeOf = (instrument: Instrument, of: EnvelopeOf): Envelope => {
  const { attack, decay, sustain, release } = ENVELOPE_KEYS[of]
  return { attack: instrument[attack], decay: instrument[decay], sustain: instrument[sustain], release: instrument[release] }
}
/** As a change of the instrument. */
export const withEnvelope = (envelope: Envelope, of: EnvelopeOf): Partial<Instrument> =>
  Object.fromEntries(Object.entries(ENVELOPE_KEYS[of]).map(([key, name]) => [name, envelope[key as keyof Envelope]]))

export const ENVELOPES: readonly { id: string; label: string; envelope: Envelope }[] = [
  { id: 'pluck', label: 'plucked', envelope: { attack: 0.003, decay: 0.7, sustain: 0, release: 0.4 } },
  { id: 'stab', label: 'short', envelope: { attack: 0.002, decay: 0.15, sustain: 0, release: 0.08 } },
  { id: 'organ', label: 'held', envelope: { attack: 0.01, decay: 0.1, sustain: 1, release: 0.06 } },
  { id: 'piano', label: 'struck', envelope: { attack: 0.002, decay: 2.5, sustain: 0.1, release: 0.35 } },
  { id: 'swell', label: 'swelling', envelope: { attack: 0.9, decay: 1.5, sustain: 0.8, release: 1.5 } },
]
