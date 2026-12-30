// Making loops from notes. Its own entry, "undersong/synth", as a game that only plays music doesn't need it.
export * from './types.ts'
export * from './pattern.ts'
export { INSTRUMENT_RANGES, PRESETS, type Preset, type Range } from './presets.ts'
export { pitchFrequency, renderNote, renderPattern } from './render.ts'
export { wavFile } from './wav.ts'
export { canEncodeOgg, encodeLoop, OPUS_RATE } from '../files/ogg.ts'
