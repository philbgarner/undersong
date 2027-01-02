import type { Echo, Reverb } from '../model/types.ts'

/** 'own' is the instrument's `tone`. */
export type Wave = 'sine' | 'triangle' | 'square' | 'saw' | 'own'

export const WAVES: readonly Wave[] = ['sine', 'triangle', 'square', 'saw', 'own']

/** A wave cut out of a sound. cutTone makes one. */
export interface Tone {
  /** Where it came from. */
  name: string
  /** How many periods of a pitch are in it. */
  cycles: number
  /** TONE_SIZE numbers of 16 bits, lowest byte first, as base64. */
  data: string
  /** How it was cut, to change that later. `source` is the id of the sound, in the project's `sources`. */
  cut?: Cut & { source: string }
}

/** Which piece of a sound a tone is. */
export interface Cut {
  /** In seconds from the start of the sound. */
  start: number
  /** How long it is. TONE_SECONDS has the limits. */
  seconds: number
  /** Makes it a whole number of periods, if the sound has a pitch there. */
  fit: boolean
}

/** How a note sounds. Times are in seconds. INSTRUMENT_RANGES says what each number may be. */
export interface Instrument {
  wave: Wave
  /** Kept with another wave too, to go back to. */
  tone?: Tone
  /** How loud a second wave is next to the first. */
  second: number
  /** How far the second one is above the first, in semitones. */
  interval: number
  /** How far the two are out of tune, in cents. It makes the sound full and wide. */
  detune: number
  /** How loud the waves are, from 0 to 1. At 0 only the noise is left. */
  waves: number
  /** How loud the hiss is that comes on top of them. */
  noise: number
  /** From 0 to 1: more overtones that don't belong, as in a bell. */
  metal: number
  attack: number
  /** From the loudest to `sustain`. */
  decay: number
  /** How loud a note stays while it is held. */
  sustain: number
  /** After the note's end. */
  release: number
  /** The same four for the hiss, which comes and goes by itself. */
  noiseAttack: number
  noiseDecay: number
  noiseSustain: number
  noiseRelease: number
  /** Everything above this is taken out, in Hz. */
  cutoff: number
  /** Everything below this gets weaker, in Hz. It makes hats and snares crisp. */
  lowCut: number
  /** How much the sound rings at the cutoff. */
  resonance: number
  /** How far the cutoff begins above that, in octaves. */
  sweep: number
  sweepTime: number
  /** How far the pitch begins above the note, in semitones. A drum is mostly this. */
  drop: number
  dropTime: number
  /** How far the pitch goes up and down, in semitones. */
  wobble: number
  /** How often, in Hz. */
  wobbleRate: number
  volume: number
}

export interface Drum {
  name: string
  /** As a MIDI note number. */
  pitch: number
  instrument: Instrument
  /** How much of it goes into the echo and the reverb of its loop, from 0 to 1. The amounts of the loop are for all drums on top of that. */
  echo: number
  reverb: number
  /** It isn't heard, here or in a file. Its notes stay. */
  muted?: boolean
}

export type ScaleId =
  | 'minor' | 'major' | 'minor-pentatonic' | 'major-pentatonic' | 'blues' | 'dorian' | 'phrygian' | 'lydian' | 'mixolydian' | 'locrian'
  | 'harmonic-minor' | 'melodic-minor' | 'phrygian-dominant' | 'hungarian-minor' | 'whole-tone'

/**
 * - slide: glides in from the note before it. The amount is how long that takes, in seconds.
 * - arpeggio: goes round between the note and the two above it that make a chord in the key. Notes per second.
 * - vibrato: the pitch goes up and down. How far, in semitones.
 * - retrigger: begins again and again while it lasts. Times per beat, a whole number.
 * - fade-in, fade-out: over which part of the note, from 0 to 1.
 * - cut: ends at once after this part of the note, from 0 to 1.
 * - delay: begins later, by this part of a beat. It ends when it would have.
 */
export type NoteEffectKind = 'slide' | 'arpeggio' | 'vibrato' | 'retrigger' | 'fade-in' | 'fade-out' | 'cut' | 'delay'

export interface NoteEffect {
  kind: NoteEffectKind
  /** What it means depends on the kind. NOTE_EFFECTS has the limits. */
  amount: number
}

export interface Note {
  /** When it begins, from 0. */
  step: number
  /** In steps. For a drum it is only how long a retrigger goes on. */
  length: number
  /** A MIDI note number: 60 is the middle C, 69 the A of 440 Hz. In a drum kit: which of the drums, from 0. */
  pitch: number
  /** From 0 to 1. */
  volume: number
  /** It belongs to one of the pattern's chords. */
  chord?: boolean
  effect?: NoteEffect
}

export type ChordKind = 'triad' | 'seventh' | 'sus2' | 'sus4' | 'fifth'

export interface Chord {
  /** The step of the scale it is built on, from 0 to 6. */
  degree: number
  kind: ChordKind
}

/** In steps, like a note. */
export interface PlacedChord extends Chord {
  step: number
  length: number
}

/** All notes at once, once per beat, or one after the other. */
export type ChordStyle = 'held' | 'beats' | 'up' | 'up-down'

export interface Chords {
  style: ChordStyle
  /** Their lowest notes are around this pitch. */
  center: number
  /** In order, and never two at once. */
  placed: readonly PlacedChord[]
}

/** Notes that make a loop. It has either one instrument or a kit of drums. The tempo is the cue's. */
export interface Pattern {
  bars: number
  stepsPerBeat: number
  /** The note the scale starts on, from 0 for C to 11 for B. */
  root: number
  scale: ScaleId
  /** The id of the preset it began with. */
  preset?: string
  instrument?: Instrument
  drums?: readonly Drum[]
  /** In the loop itself. */
  echo: Echo
  reverb: Reverb
  /** What the notes marked as `chord` were made from. */
  chords?: Chords
  notes: readonly Note[]
}
