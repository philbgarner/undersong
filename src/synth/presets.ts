import { DEFAULT_ECHO, DEFAULT_REVERB } from '../effects/effects.ts'
import type { Drum, Instrument, Pattern } from './types.ts'

export interface Range {
  min: number
  max: number
}

export const INSTRUMENT_RANGES: Readonly<Record<Exclude<keyof Instrument, 'wave' | 'tone'>, Range>> = {
  second: { min: 0, max: 1 },
  interval: { min: -24, max: 24 },
  detune: { min: 0, max: 50 },
  waves: { min: 0, max: 1 },
  noise: { min: 0, max: 1 },
  metal: { min: 0, max: 1 },
  attack: { min: 0.001, max: 3 },
  decay: { min: 0.01, max: 6 },
  sustain: { min: 0, max: 1 },
  release: { min: 0.01, max: 6 },
  noiseAttack: { min: 0.001, max: 3 },
  noiseDecay: { min: 0.01, max: 6 },
  noiseSustain: { min: 0, max: 1 },
  noiseRelease: { min: 0.01, max: 6 },
  cutoff: { min: 60, max: 18_000 },
  lowCut: { min: 5, max: 9000 },
  resonance: { min: 0, max: 1 },
  sweep: { min: 0, max: 6 },
  sweepTime: { min: 0.01, max: 4 },
  drop: { min: 0, max: 48 },
  dropTime: { min: 0.005, max: 1 },
  wobble: { min: 0, max: 2 },
  wobbleRate: { min: 0.1, max: 12 },
  volume: { min: 0, max: 1 },
}

/** What `make` fills in: the noise comes and goes with the waves, unless it says otherwise. */
type Plain = Omit<Instrument, 'noiseAttack' | 'noiseDecay' | 'noiseSustain' | 'noiseRelease'>
const PLAIN: Plain = {
  wave: 'sine', second: 0, interval: 0, detune: 0, waves: 1, noise: 0, metal: 0, attack: 0.003, decay: 0.4, sustain: 0.5, release: 0.15,
  cutoff: 12_000, lowCut: 20, resonance: 0, sweep: 0, sweepTime: 0.2, drop: 0, dropTime: 0.05, wobble: 0, wobbleRate: 5, volume: 0.5,
}
const make = (change: Partial<Instrument>): Instrument => {
  const all = { ...PLAIN, ...change }
  return { ...all, noiseAttack: all.attack, noiseDecay: all.decay, noiseSustain: all.sustain, noiseRelease: all.release, ...change }
}
const hit = (change: Partial<Instrument>) => make({ attack: 0.001, sustain: 0, release: 0.02, ...change })

const WARM_KIT: readonly Drum[] = [
  { name: 'Kick', pitch: 31, instrument: hit({ decay: 0.42, drop: 30, dropTime: 0.07, cutoff: 3000, volume: 0.75 }), echo: 0, reverb: 0.12 },
  { name: 'Snare', pitch: 54, instrument: hit({ wave: 'triangle', waves: 0.35, noise: 0.65, decay: 0.24, drop: 7, dropTime: 0.04, cutoff: 8500, lowCut: 180, volume: 1 }), echo: 0, reverb: 0.12 },
  { name: 'Rim', pitch: 79, instrument: hit({ wave: 'triangle', metal: 0.4, waves: 0.85, noise: 0.15, decay: 0.05, cutoff: 6000, lowCut: 300, volume: 0.7 }), echo: 0, reverb: 0.12 },
  { name: 'Hat', pitch: 90, instrument: hit({ wave: 'square', waves: 0.08, noise: 0.92, metal: 0.6, decay: 0.08, cutoff: 15_000, lowCut: 3000, volume: 0.85 }), echo: 0, reverb: 0.12 },
  { name: 'Open hat', pitch: 90, instrument: hit({ wave: 'square', waves: 0.08, noise: 0.92, metal: 0.6, decay: 0.32, cutoff: 14_000, lowCut: 3000, volume: 0.65 }), echo: 0, reverb: 0.12 },
  { name: 'Low tom', pitch: 43, instrument: hit({ decay: 0.4, drop: 9, dropTime: 0.1, waves: 0.96, noise: 0.04, cutoff: 2500, volume: 0.6 }), echo: 0, reverb: 0.12 },
  { name: 'High tom', pitch: 50, instrument: hit({ decay: 0.32, drop: 9, dropTime: 0.09, waves: 0.96, noise: 0.04, cutoff: 3000, volume: 0.55 }), echo: 0, reverb: 0.12 },
]

const CHIP_KIT: readonly Drum[] = [
  { name: 'Kick', pitch: 33, instrument: hit({ wave: 'triangle', decay: 0.2, drop: 36, dropTime: 0.06, volume: 0.8 }), echo: 0, reverb: 0 },
  { name: 'Snare', pitch: 60, instrument: hit({ wave: 'square', waves: 0.15, noise: 0.85, decay: 0.14, drop: 12, dropTime: 0.03, cutoff: 12_000, lowCut: 150, volume: 0.65 }), echo: 0, reverb: 0 },
  { name: 'Hat', pitch: 96, instrument: hit({ waves: 0, noise: 1, decay: 0.035, cutoff: 16_000, lowCut: 4000, volume: 0.45 }), echo: 0, reverb: 0 },
  { name: 'Open hat', pitch: 96, instrument: hit({ waves: 0, noise: 1, decay: 0.16, cutoff: 16_000, lowCut: 4000, volume: 0.4 }), echo: 0, reverb: 0 },
  { name: 'Tom', pitch: 48, instrument: hit({ wave: 'triangle', decay: 0.18, drop: 14, dropTime: 0.1, volume: 0.6 }), echo: 0, reverb: 0 },
  { name: 'Zap', pitch: 69, instrument: hit({ wave: 'square', decay: 0.12, drop: 30, dropTime: 0.1, cutoff: 9000, volume: 0.25 }), echo: 0, reverb: 0 },
]

const wet = (echo: number, reverb: number) => ({ echo: { ...DEFAULT_ECHO, amount: echo }, reverb: { ...DEFAULT_REVERB, amount: reverb } })

export interface Preset {
  id: string
  name: string
  /** The lowest note to offer first, as a MIDI note number. */
  low: number
  /** Everything it sets in a pattern. */
  sound: Pick<Pattern, 'instrument' | 'drums' | 'echo' | 'reverb'>
}

/** The drums of a kit say how much of each goes in, so the kit itself lets all of that through. */
export const PRESETS: readonly Preset[] = [
  { id: 'drums', name: 'Drum kit', low: 0, sound: { drums: WARM_KIT, ...wet(1, 1) } },
  { id: 'chip-drums', name: 'Chip drums', low: 0, sound: { drums: CHIP_KIT, ...wet(1, 1) } },
  {
    id: 'bass', name: 'Bass', low: 33,
    sound: {
      instrument: make({ wave: 'saw', second: 0.7, interval: -12, detune: 6, decay: 0.5, sustain: 0.55, release: 0.12, cutoff: 420, resonance: 0.25, sweep: 2.2, sweepTime: 0.25, volume: 0.4 }),
      ...wet(0, 0),
    },
  },
  {
    id: 'pluck', name: 'Pluck', low: 57,
    sound: {
      instrument: make({ wave: 'triangle', second: 0.45, interval: 12, detune: 9, decay: 0.7, sustain: 0, release: 0.4, cutoff: 1500, resonance: 0.15, sweep: 2.5, sweepTime: 0.18, volume: 0.38 }),
      ...wet(0.35, 0.3),
    },
  },
  {
    id: 'lead', name: 'Lead', low: 60,
    sound: {
      instrument: make({ wave: 'saw', second: 0.9, detune: 14, attack: 0.02, decay: 0.6, sustain: 0.6, release: 0.25, cutoff: 2400, resonance: 0.2, sweep: 1, sweepTime: 0.3, wobble: 0.12, wobbleRate: 5.2, volume: 0.28 }),
      ...wet(0.3, 0.25),
    },
  },
  {
    id: 'pad', name: 'Pad', low: 48,
    sound: {
      instrument: make({ wave: 'saw', second: 1, detune: 18, attack: 0.7, decay: 2, sustain: 0.8, release: 1.6, cutoff: 900, resonance: 0.05, wobble: 0.05, wobbleRate: 0.6, volume: 0.18 }),
      ...wet(0, 0.55),
    },
  },
  {
    id: 'bell', name: 'Bell', low: 69,
    sound: {
      instrument: make({ metal: 0.45, second: 0.25, interval: 12, detune: 4, attack: 0.002, decay: 2.2, sustain: 0, release: 1.4, volume: 0.2 }),
      ...wet(0.2, 0.45),
    },
  },
  {
    id: 'chip-bass', name: 'Chip bass', low: 33,
    sound: { instrument: make({ wave: 'triangle', decay: 0.3, sustain: 0.8, release: 0.03, volume: 0.5 }), ...wet(0, 0) },
  },
  {
    id: 'chip-lead', name: 'Chip lead', low: 60,
    sound: {
      instrument: make({ wave: 'square', attack: 0.002, decay: 0.25, sustain: 0.55, release: 0.04, cutoff: 9000, wobble: 0.15, wobbleRate: 6, volume: 0.24 }),
      ...wet(0.2, 0),
    },
  },
]
