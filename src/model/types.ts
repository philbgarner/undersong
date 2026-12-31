/** When a change may happen: at once, or at the next beat, bar or start of the cue's loop. */
export type Quantize = 'now' | 'beat' | 'bar' | 'loop'

export const QUANTIZE: readonly Quantize[] = ['now', 'beat', 'bar', 'loop']

/** The musical time of a cue. */
export interface Grid {
  bpm: number
  beatsPerBar: number
}

/** One of the stems that a composition plays. */
export interface Track {
  /** The id of the stem. That one is never a composition itself. */
  stem: string
  /** In the composition, instead of the stem's own volume. 1 is as recorded. */
  volume: number
  /** The bars it is heard in, from 0 and in order. */
  bars: readonly number[]
  /** The ids of states: it is heard only while one of them is active. Left out: whenever the composition is. */
  states?: readonly string[]
}

/** Stems put together bar by bar. While it plays, they are heard as a part of it and not by themselves as well. */
export interface Composition {
  /** Its length. A shorter stem repeats, in step with the composition's own start. */
  bars: number
  tracks: readonly Track[]
}

/** One audio file that plays in time with the others, or a composition of other stems. */
export interface Stem {
  id: string
  name: string
  /** Which audio it plays. The host gives the audio itself to the engine, under this id. Left out for a composition. */
  assetId?: string
  /** The stems it plays, instead of audio of its own. Its volume, filters and effects work on all of them. */
  composition?: Composition
  /** Its volume whenever it is heard, on top of what the state asks for. 1 is as recorded. */
  volume: number
  /** The section it belongs to. Left out: it plays on through every section. */
  section?: string
  /** Takes away what is below this many hertz: a high-pass. From FILTER_HERTZ.min, which is also the default and takes nothing. */
  lowCut?: number
  /** Takes away what is above this many hertz: a low-pass. Up to FILTER_HERTZ.max, which is also the default and takes nothing. */
  highCut?: number
  /** How much of it goes into the cue's echo, from 0 to 1. Default 0. */
  echo?: number
  /** How much of it goes into the cue's reverb, from 0 to 1. Default 0. */
  reverb?: number
}

/** Repeats in time with the music, shared by the stems of a cue. */
export interface Echo {
  /** From one repeat to the next. */
  beats: number
  /** How loud each repeat is next to the one before, from 0 (only one) to ECHO_REPEAT_MAX. */
  repeat: number
}

/** The room that the stems of a cue share. */
export interface Reverb {
  /** How long it takes to die away. */
  seconds: number
}

/** A part of the music that takes the place of another, and starts from its beginning when it does. */
export interface Section {
  id: string
  name: string
  /** The length of its loop, for changes on "loop". */
  bars: number
}

/**
 * What should be heard, as a volume per stem id. A stem that is left out is decided by what is active below this state,
 * so a state can set the whole mix or only add one stem to it. The same goes for the section.
 */
export interface MixState {
  id: string
  name: string
  mix: Readonly<Record<string, number>>
  /** The section to play. */
  section?: string
}

/**
 * What an event does. With `off` the state is held from the `on` event until the `off` event with the same id.
 * Without it the state stays until another such rule goes off.
 */
export interface Rule {
  id: string
  /** The name of the event, such as "enter". */
  on: string
  /** The event that ends it, such as "leave". */
  off?: string
  /** Only for events with this id, such as "crypt". Left out: for every id. */
  target?: string
  /** The id of a state. */
  state: string
  quantize: Quantize
  /** In seconds. Between sections it is a crossfade: keep it short there, or the first beat is lost in it. */
  fade: number
  /** Of the held states, the highest decides. Equal ones: the latest. Default 0. */
  priority?: number
}

/** A piece of music: stems on one grid, and how events change them. */
export interface Cue extends Grid {
  id: string
  name: string
  /** The length of its loop, for changes on "loop" while no section plays. A stem may be shorter, and then repeats. */
  bars: number
  stems: readonly Stem[]
  sections?: readonly Section[]
  states: readonly MixState[]
  /** The state to start in. Without one, nothing is heard until an event asks for it. */
  initial?: string
  rules: readonly Rule[]
  /** Only heard on stems that ask for it. Default DEFAULT_ECHO. */
  echo?: Echo
  /** Only heard on stems that ask for it. Default DEFAULT_REVERB. */
  reverb?: Reverb
}
