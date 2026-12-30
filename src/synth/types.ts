export type Wave = 'sine' | 'triangle' | 'square' | 'saw'

export const WAVES: readonly Wave[] = ['sine', 'triangle', 'square', 'saw']

/** How a note sounds. Times are in seconds. INSTRUMENT_RANGES says what each number may be. */
export interface Instrument {
  wave: Wave
  /** How loud a second wave is next to the first. */
  second: number
  /** How far the second one is above the first, in semitones. */
  interval: number
  /** How far the two are out of tune, in cents. It makes the sound full and wide. */
  detune: number
  /** Hiss, on top of the waves. 1 is only hiss. */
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
}

export type ScaleId = 'minor' | 'major' | 'minor-pentatonic' | 'major-pentatonic' | 'dorian' | 'phrygian' | 'harmonic-minor'

export interface Note {
  /** When it begins, from 0. */
  step: number
  /** In steps. A drum doesn't use it. */
  length: number
  /** A MIDI note number: 60 is the middle C, 69 the A of 440 Hz. In a drum kit: which of the drums, from 0. */
  pitch: number
  /** From 0 to 1. */
  volume: number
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
  /** How much echo and reverb is in the loop itself, from 0 to 1. */
  echo: number
  reverb: number
  notes: readonly Note[]
}
