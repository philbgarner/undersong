// Making loops from notes. Its own entry, "undersong/synth", as a game that only plays music doesn't need it.
export * from './types.ts'
export * from './pattern.ts'
export { NOTE_EFFECT_KINDS, NOTE_EFFECTS, type NoteEffectInfo } from './noteEffects.ts'
export {
  chordAt, CHORD_KINDS, CHORD_STYLES, chordName, chordPitches, fillChords, progressionsFor, setChord, startChords, writeChords, type Progression,
} from './chords.ts'
export { copyNotes, pasteNotes, placeClip, stepsBetween, type Clip, type ClipPlace } from './clip.ts'
export {
  createComposition, isHeard, mixComposition, removeTrack, setCompositionBars, setHeard, setTrackVolume, usedStems, type Ingredient,
} from './composition.ts'
export { COMPOSITION_BARS_MAX, validateComposition } from '../model/composition.ts'
export type { Composition, Track } from '../model/types.ts'
export { cutTone, loudestAt, TONE_SECONDS, toneWave, type Cut } from './tone.ts'
export { INSTRUMENT_RANGES, PRESETS, type Preset, type Range } from './presets.ts'
export { pitchFrequency, renderNote, renderPattern, renderPatternNote } from './render.ts'
export { wavFile } from './wav.ts'
export { canEncodeOgg, encodeLoop, OPUS_RATE } from '../files/ogg.ts'
