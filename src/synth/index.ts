// Making loops from notes. Its own entry, "undersong/synth", as a game that only plays music doesn't need it.
export * from './types.ts'
export * from './pattern.ts'
export { NOTE_EFFECT_KINDS, NOTE_EFFECTS, type NoteEffectInfo } from './noteEffects.ts'
export {
  chordAt, chordCount, CHORD_KINDS, CHORD_STYLES, chordName, chordPitches, fillChords, progressionsFor, setChord, startChords, writeChords, type Progression,
} from './chords.ts'
export { copySelected, moveNotes, notesInBox, removeNotes, resizeNotes, type NoteSpot } from './selection.ts'
export { copyNotes, pasteNotes, placeClip, stepsBetween, type Clip, type ClipPlace } from './clip.ts'
export {
  createArrangement, isHeard, mixArrangement, removeTrack, setArrangementBars, setHeard, setTrackVolume, usedStems, type Ingredient,
} from './arrangement.ts'
export { ARRANGEMENT_BARS_MAX, validateArrangement } from '../model/arrangement.ts'
export type { Arrangement, Track } from '../model/types.ts'
export { cutTone, loudestAt, TONE_SECONDS, toneWave } from './tone.ts'
export { findTempo, type Tempo } from './tempo.ts'
export { spectrogram, wholeBars } from './recording.ts'
export { INSTRUMENT_RANGES, PRESETS, type Preset, type Range } from './presets.ts'
export { DRUM_LEVEL_RATE, drumLevels, pitchFrequency, renderNote, renderPattern, renderPatternNote, renderRounds, renderWithTail, type Rounds } from './render.ts'
export { DEFAULT_ECHO, DEFAULT_REVERB, ROOMS, type Room, type Stereo } from '../effects/effects.ts'
export { performedNote } from './perform.ts'
export { wavFile } from './wav.ts'
export { canEncodeOgg, encodeLoop, OPUS_RATE } from '../files/ogg.ts'
