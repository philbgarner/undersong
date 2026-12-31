// The settings of an instrument, as sliders. Hearing goes by ratios, so times and frequencies do too: their sliders are from 0 to 1.
import { INSTRUMENT_RANGES, PRESETS, type Instrument, type Pattern } from '../../src/synth/index.ts'

/** The volume of a soft note. */
export const SOFT = 0.5

type NumberKey = keyof typeof INSTRUMENT_RANGES

export interface Setting {
  key: NumberKey
  label: string
  byRatio: boolean
  /** Of the arrow keys. With `byRatio` a part of the whole way. */
  step: number
  format(value: number): string
}

export const percent = (value: number) => `${Math.round(value * 100)}%`
export const time = (value: number) => (value < 1 ? `${Math.round(value * 1000)} ms` : `${value.toFixed(1)} s`)
export const hertz = (value: number) => (value < 1000 ? `${Math.round(value)} Hz` : `${(value / 1000).toFixed(1)} kHz`)
const semitones = (value: number) => `${Math.round(value * 100) / 100} st`

const setting = (key: NumberKey, label: string, format: Setting['format'], step = 0.01): Setting => ({ key, label, format, step, byRatio: false })
const byRatio = (key: NumberKey, label: string, format: Setting['format']): Setting => ({ key, label, format, step: 0.005, byRatio: true })

export const SETTINGS: readonly Setting[] = [
  setting('volume', 'Volume', percent),
  setting('second', 'Sub', percent),
  setting('interval', 'Sub Tune', semitones, 1),
  setting('detune', 'Detune', (value) => `${Math.round(value)} cents`, 1),
  setting('noise', 'Noise', percent),
  setting('metal', 'Metal', percent),
  byRatio('attack', 'Attack', time),
  byRatio('decay', 'Decay', time),
  setting('sustain', 'Sustain', percent),
  byRatio('release', 'Release', time),
  byRatio('cutoff', 'LP Filter', hertz),
  byRatio('lowCut', 'HP Filter', hertz),
  setting('resonance', 'Filter Res', percent),
  setting('sweep', 'Filter Env Amt', (value) => `${value.toFixed(1)} oct`, 0.1),
  byRatio('sweepTime', 'Filter Env Decay', time),
  setting('drop', 'Pitch Env Amt', semitones, 1),
  byRatio('dropTime', 'Pitch Env Decay', time),
  setting('wobble', 'Vibrato', semitones),
  byRatio('wobbleRate', 'Vibrato Speed', (value) => `${value.toFixed(1)} Hz`),
]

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

const clamp = (value: number, key: NumberKey) => Math.min(INSTRUMENT_RANGES[key].max, Math.max(INSTRUMENT_RANGES[key].min, value))

/** Where a slider from 0 to 1 is for a value. */
export function toSlider({ key, byRatio }: Pick<Setting, 'key' | 'byRatio'>, value: number): number {
  const { min, max } = INSTRUMENT_RANGES[key]
  return byRatio ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min)
}

export function fromSlider({ key, byRatio }: Pick<Setting, 'key' | 'byRatio'>, at: number): number {
  const { min, max } = INSTRUMENT_RANGES[key]
  return clamp(byRatio ? min * (max / min) ** at : min + (max - min) * at, key)
}

/** The instrument as its preset has it. */
export function presetInstrument({ preset }: Pattern, drum: number): Instrument | undefined {
  const sound = PRESETS.find(({ id }) => id === preset)?.sound
  return sound?.drums?.[drum]?.instrument ?? sound?.instrument
}

/** Another length: how it falls and how it fades out change together, in the measure that the preset has. */
export function withLength(instrument: Instrument, preset: Instrument | undefined, decay: number): Partial<Instrument> {
  const base = preset ?? instrument
  return { decay: clamp(decay, 'decay'), release: clamp((base.release * decay) / base.decay, 'release') }
}

/** The volume of a note over time, in four numbers. */
export type Envelope = Pick<Instrument, 'attack' | 'decay' | 'sustain' | 'release'>

export const ENVELOPES: readonly { id: string; label: string; envelope: Envelope }[] = [
  { id: 'pluck', label: 'plucked', envelope: { attack: 0.003, decay: 0.7, sustain: 0, release: 0.4 } },
  { id: 'stab', label: 'short', envelope: { attack: 0.002, decay: 0.15, sustain: 0, release: 0.08 } },
  { id: 'organ', label: 'held', envelope: { attack: 0.01, decay: 0.1, sustain: 1, release: 0.06 } },
  { id: 'piano', label: 'struck', envelope: { attack: 0.002, decay: 2.5, sustain: 0.1, release: 0.35 } },
  { id: 'swell', label: 'swelling', envelope: { attack: 0.9, decay: 1.5, sustain: 0.8, release: 1.5 } },
]
