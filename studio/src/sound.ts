// The settings of an instrument, as sliders. Hearing goes by ratios, so times and frequencies do too: their sliders are from 0 to 1.
import { INSTRUMENT_RANGES, PRESETS, type Instrument, type Pattern } from '../../src/synth/index.ts'

/** The volume of a soft note. */
export const SOFT = 0.5

type NumberKey = keyof typeof INSTRUMENT_RANGES

export interface Setting {
  key: NumberKey
  label: string
  byRatio: boolean
  format(value: number): string
}

export const percent = (value: number) => `${Math.round(value * 100)}%`
export const time = (value: number) => (value < 1 ? `${Math.round(value * 1000)} ms` : `${value.toFixed(1)} s`)
export const hertz = (value: number) => (value < 1000 ? `${Math.round(value)} Hz` : `${(value / 1000).toFixed(1)} kHz`)
const semitones = (value: number) => `${Math.round(value * 100) / 100} st`

const setting = (key: NumberKey, label: string, format: Setting['format'], byRatio = false): Setting => ({ key, label, format, byRatio })

export const SETTINGS: readonly Setting[] = [
  setting('volume', 'Volume', percent),
  setting('second', 'Second wave', percent),
  setting('interval', 'It is higher by', semitones),
  setting('detune', 'Out of tune', (value) => `${Math.round(value)} cents`),
  setting('noise', 'Hiss', percent),
  setting('metal', 'Metal', percent),
  setting('attack', 'Fade in', time, true),
  setting('decay', 'Fall', time, true),
  setting('sustain', 'Held volume', percent),
  setting('release', 'Fade out', time, true),
  setting('cutoff', 'High cut (low-pass)', hertz, true),
  setting('lowCut', 'Low cut (high-pass)', hertz, true),
  setting('resonance', 'Ringing', percent),
  setting('sweep', 'High cut falls by', (value) => `${value.toFixed(1)} oct`),
  setting('sweepTime', 'In', time, true),
  setting('drop', 'Pitch falls by', semitones),
  setting('dropTime', 'In', time, true),
  setting('wobble', 'Wobble', semitones),
  setting('wobbleRate', 'Wobble speed', (value) => `${value.toFixed(1)} Hz`, true),
]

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
