import type { Arrangement, Cue, Echo, MixState, Reverb, Rule, Section, Stem, Track } from './types.ts'
import { INSTRUMENT_RANGES } from '../synth/presets.ts'
import { validatePattern } from '../synth/pattern.ts'
import type { Chords, Drum, Instrument, Note, NoteEffect, Pattern, PlacedChord, Tone } from '../synth/types.ts'
import { validateCue } from './validate.ts'

export const PROJECT_VERSION = 3
/** The oldest one that can still be read. */
const OLDEST_VERSION = 2

/** The brightness of a room until version 2, and the low-pass that now comes nearest to what was heard of it. */
const OLD_TONES: readonly (readonly [tone: number, hertz: number])[] = [
  [0.1, 300], [0.2, 480], [0.3, 860], [0.4, 1260], [0.55, 2200], [0.6, 2700], [0.7, 4300], [0.8, 7700], [0.9, 20_000],
]
function hertzOfTone(tone: number): number {
  const next = OLD_TONES.findIndex(([one]) => one >= tone)
  const [to, high] = OLD_TONES.at(next) as [number, number]
  const [from, low] = OLD_TONES[Math.max(0, next - 1)] as [number, number]
  return next <= 0 ? high : Math.round(low * (high / low) ** ((tone - from) / (to - from)))
}

/** A sound that stems use, by its id. */
export interface Asset {
  id: string
  /** Its file name, without a folder. No two assets have the same. */
  file: string
  /** The notes it was made from, for a sound that was made here. */
  pattern?: Pattern
}

/** A sound that tones were cut from, kept so that they can be cut again. No stem plays it. */
export interface SoundSource {
  id: string
  /** Its file name, without a folder. No two sources have the same. */
  file: string
}

/** Everything but the audio itself: what `project.json` holds, and what a game needs next to its own sounds. */
export interface Project {
  assets: readonly Asset[]
  cues: readonly Cue[]
  /** Only for an editor. A game has no use for them. */
  sources?: readonly SoundSource[]
  /** Who made the music and how it may be used, as the composer wrote it. A game should show it. */
  credits?: string
}

/** A file name that is safe on every system and that none of `taken` has. */
export function uniqueFileName(name: string, taken: Iterable<string>): string {
  // eslint-disable-next-line no-control-regex
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+|[. ]+$/g, '') || 'audio'
  const used = new Set([...taken].map((one) => one.toLowerCase()))
  const dot = safe.lastIndexOf('.')
  const [base, end] = dot > 0 ? [safe.slice(0, dot), safe.slice(dot)] : [safe, '']
  let file = safe
  for (let n = 2; used.has(file.toLowerCase()); n++) file = `${base}-${n}${end}`
  return file
}

/** What is wrong with a project, in words. Empty when it can be used. */
export function validateProject({ assets, cues, sources = [] }: Project): string[] {
  const problems: string[] = []
  const idsOf = (all: readonly SoundSource[]) => {
    const ids = new Set<string>()
    const files: string[] = []
    for (const { id, file } of all) {
      if (ids.has(id)) problems.push(`Two sounds have the id "${id}"`)
      if (file !== uniqueFileName(file, [])) problems.push(`"${file}" can't be a file name`)
      else if (file !== uniqueFileName(file, files)) problems.push(`Two sounds have the file name "${file}"`)
      ids.add(id)
      files.push(file)
    }
    return ids
  }
  const ids = idsOf(assets)
  const sourceIds = idsOf(sources)
  for (const { file, pattern } of assets) {
    if (!pattern) continue
    problems.push(...validatePattern(pattern).map((problem) => `${file}: ${problem}`))
    const source = pattern.instrument?.tone?.cut?.source
    if (source !== undefined && !sourceIds.has(source)) problems.push(`${file}: its tone was cut from the sound "${source}", which doesn't exist`)
  }
  const cueIds = new Set<string>()
  for (const cue of cues) {
    if (cueIds.has(cue.id)) problems.push(`Two cues have the id "${cue.id}"`)
    cueIds.add(cue.id)
    problems.push(...validateCue(cue).map((problem) => `${cue.name}: ${problem}`))
    for (const { name, assetId } of cue.stems) {
      if (assetId !== undefined && !ids.has(assetId)) problems.push(`${cue.name}: stem "${name}" uses the sound "${assetId}", which doesn't exist`)
    }
  }
  return problems
}

function insist(problems: string[], what: string) {
  if (problems.length > 0) throw new Error(`${what} ${problems.join('. ')}.`)
}

/** The text of `project.json`. Throws on a project that validateProject rejects. */
export function serializeProject(project: Project): string {
  insist(validateProject(project), "The project can't be saved.")
  const { assets, cues, sources, credits } = project
  return `${JSON.stringify({ format: 'undersong', version: PROJECT_VERSION, credits, assets, cues, sources }, null, 2)}\n`
}

// Reading. The text can come from anywhere, so every field is checked, and what isn't known is left out.

type Fields = Record<string, unknown>

function fields(value: unknown, where: string): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${where} is not an object`)
  return value as Fields
}

function text(from: Fields, key: string, where: string): string {
  const value = from[key]
  if (typeof value !== 'string') throw new Error(`${where} has no text "${key}"`)
  return value
}

function number(from: Fields, key: string, where: string): number {
  const value = from[key]
  if (typeof value !== 'number') throw new Error(`${where} has no number "${key}"`)
  return value
}

function list<T>(from: Fields, key: string, where: string, read: (item: Fields, where: string) => T): T[] {
  const value = from[key]
  if (!Array.isArray(value)) throw new Error(`${where} has no list "${key}"`)
  return value.map((item, i) => read(fields(item, `${where}, ${key} ${i + 1}`), `${where}, ${key} ${i + 1}`))
}

/** A field that may be left out, as something to spread. */
function optional<K extends string, T>(from: Fields, key: K, where: string, read: (from: Fields, key: string, where: string) => T) {
  return (from[key] === undefined ? {} : { [key]: read(from, key, where) }) as { [key in K]?: T }
}

function listOf<T extends 'number' | 'string'>(from: Fields, key: string, where: string, type: T) {
  const value = from[key]
  if (!Array.isArray(value) || !value.every((item) => typeof item === type)) throw new Error(`${where} has no list of ${type}s "${key}"`)
  return value as (T extends 'number' ? number : string)[]
}

const readTrack = (from: Fields, where: string): Track => ({
  stem: text(from, 'stem', where),
  volume: number(from, 'volume', where),
  bars: listOf(from, 'bars', where, 'number'),
  ...optional(from, 'states', where, (track, key, place) => listOf(track, key, place, 'string')),
  ...optional(from, 'except', where, (track, key, place) => listOf(track, key, place, 'string')),
})

function readArrangement(from: Fields, key: string, asWhere: string): Arrangement {
  const where = `${asWhere}, ${key}`
  const arrangement = fields(from[key], where)
  return { bars: number(arrangement, 'bars', where), tracks: list(arrangement, 'tracks', where, readTrack) }
}

const readEcho = (from: Fields, key: string, asWhere: string): Echo => {
  const where = `${asWhere}, ${key}`
  const echo = fields(from[key], where)
  return { amount: number(echo, 'amount', where), beats: number(echo, 'beats', where), ...optional(echo, 'seconds', where, number), repeat: number(echo, 'repeat', where) }
}

const readReverb = (from: Fields, key: string, asWhere: string): Reverb => {
  const where = `${asWhere}, ${key}`
  const reverb = fields(from[key], where)
  const highCut = reverb.highCut === undefined && reverb.tone !== undefined ? hertzOfTone(number(reverb, 'tone', where)) : number(reverb, 'highCut', where)
  return { amount: number(reverb, 'amount', where), seconds: number(reverb, 'seconds', where), size: number(reverb, 'size', where), highCut }
}

const readStem = (from: Fields, where: string): Stem => ({
  id: text(from, 'id', where),
  name: text(from, 'name', where),
  ...optional(from, 'assetId', where, text),
  ...optional(from, 'bars', where, number),
  ...optional(from, 'from', where, number),
  ...optional(from, 'arrangement', where, readArrangement),
  volume: number(from, 'volume', where),
  ...optional(from, 'section', where, text),
  ...optional(from, 'lowCut', where, number),
  ...optional(from, 'highCut', where, number),
  ...optional(from, 'echo', where, readEcho),
  ...optional(from, 'reverb', where, readReverb),
})

const readSection = (from: Fields, where: string): Section => ({
  id: text(from, 'id', where),
  name: text(from, 'name', where),
  bars: number(from, 'bars', where),
})

function readState(from: Fields, where: string): MixState {
  const mix = fields(from.mix, `${where}, mix`)
  return {
    id: text(from, 'id', where),
    name: text(from, 'name', where),
    mix: Object.fromEntries(Object.keys(mix).map((stem) => [stem, number(mix, stem, `${where}, mix`)])),
    ...optional(from, 'section', where, text),
  }
}

const readRule = (from: Fields, where: string): Rule => ({
  id: text(from, 'id', where),
  on: text(from, 'on', where),
  ...optional(from, 'off', where, text),
  ...optional(from, 'target', where, text),
  state: text(from, 'state', where),
  // An unknown one is refused by validateCue.
  quantize: text(from, 'quantize', where) as Rule['quantize'],
  fade: number(from, 'fade', where),
  ...optional(from, 'priority', where, number),
})

const readCue = (from: Fields, where: string): Cue => ({
  id: text(from, 'id', where),
  name: text(from, 'name', where),
  bpm: number(from, 'bpm', where),
  beatsPerBar: number(from, 'beatsPerBar', where),
  bars: number(from, 'bars', where),
  stems: list(from, 'stems', where, readStem),
  ...(from.sections === undefined ? {} : { sections: list(from, 'sections', where, readSection) }),
  states: list(from, 'states', where, readState),
  ...optional(from, 'initial', where, text),
  rules: list(from, 'rules', where, readRule),
})

const INSTRUMENT_NUMBERS = Object.keys(INSTRUMENT_RANGES) as (keyof typeof INSTRUMENT_RANGES)[]

function readCut(from: Fields, key: string, asWhere: string): NonNullable<Tone['cut']> {
  const where = `${asWhere}, ${key}`
  const cut = fields(from[key], where)
  return { source: text(cut, 'source', where), start: number(cut, 'start', where), seconds: number(cut, 'seconds', where), fit: cut.fit === true }
}

function readTone(from: Fields, key: string, where: string): Tone {
  const tone = fields(from[key], `${where}, ${key}`)
  return {
    name: text(tone, 'name', where), cycles: number(tone, 'cycles', where), data: text(tone, 'data', where), ...optional(tone, 'cut', where, readCut),
  }
}

/** Until version 2 the noise took the place of the waves, and came and went with them. */
const withNoise = (from: Fields): Fields => (from.waves !== undefined || typeof from.noise !== 'number' ? from : {
  ...from, waves: 1 - from.noise, noiseAttack: from.attack, noiseDecay: from.decay, noiseSustain: from.sustain, noiseRelease: from.release,
})

function readInstrument(from: Fields, key: string, where: string): Instrument {
  const place = `${where}, ${key}`
  const instrument = withNoise(fields(from[key], place))
  const numbers = Object.fromEntries(INSTRUMENT_NUMBERS.map((name) => [name, number(instrument, name, place)]))
  // An unknown wave is refused by validatePattern, as is an unknown scale.
  return { ...numbers, wave: text(instrument, 'wave', place), ...optional(instrument, 'tone', place, readTone) } as unknown as Instrument
}

const readDrum = (from: Fields, where: string): Drum => ({
  name: text(from, 'name', where),
  pitch: number(from, 'pitch', where),
  instrument: readInstrument(from, 'instrument', where),
  echo: number(from, 'echo', where),
  reverb: number(from, 'reverb', where),
  ...(from.muted === true ? { muted: true } : {}),
})

// Unknown kinds are refused by validatePattern.
const readNoteEffect = (from: Fields, key: string, where: string): NoteEffect => {
  const effect = fields(from[key], `${where}, ${key}`)
  return { kind: text(effect, 'kind', `${where}, ${key}`) as NoteEffect['kind'], amount: number(effect, 'amount', `${where}, ${key}`) }
}

const readNote = (from: Fields, where: string): Note => ({
  step: number(from, 'step', where),
  length: number(from, 'length', where),
  pitch: number(from, 'pitch', where),
  volume: number(from, 'volume', where),
  ...(from.chord === true ? { chord: true } : {}),
  ...optional(from, 'effect', where, readNoteEffect),
})

// Unknown kinds and styles are refused by validatePattern.
const readChord = (from: Fields, where: string): PlacedChord => ({
  degree: number(from, 'degree', where),
  kind: text(from, 'kind', where) as PlacedChord['kind'],
  step: number(from, 'step', where),
  length: number(from, 'length', where),
})

function readChords(from: Fields, key: string, where: string): Chords {
  const chords = fields(from[key], `${where}, ${key}`)
  return {
    style: text(chords, 'style', where) as Chords['style'],
    center: number(chords, 'center', where),
    placed: list(chords, 'placed', where, readChord),
  }
}

function readPattern(asset: Fields, key: string, asWhere: string): Pattern {
  const where = `${asWhere}, ${key}`
  const from = fields(asset[key], where)
  return {
    bars: number(from, 'bars', where),
    stepsPerBeat: number(from, 'stepsPerBeat', where),
    root: number(from, 'root', where),
    scale: text(from, 'scale', where) as Pattern['scale'],
    ...optional(from, 'preset', where, text),
    ...optional(from, 'instrument', where, readInstrument),
    ...(from.drums === undefined ? {} : { drums: list(from, 'drums', where, readDrum) }),
    echo: readEcho(from, 'echo', where),
    reverb: readReverb(from, 'reverb', where),
    ...optional(from, 'chords', where, readChords),
    notes: list(from, 'notes', where, readNote),
  }
}

const readAsset = (from: Fields, where: string): Asset => ({
  id: text(from, 'id', where),
  file: text(from, 'file', where),
  ...optional(from, 'pattern', where, readPattern),
})

const readSource = (from: Fields, where: string): SoundSource => ({ id: text(from, 'id', where), file: text(from, 'file', where) })

/** Reads what serializeProject wrote. Throws, saying what is wrong, on anything else. */
export function parseProject(json: string): Project {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    throw new Error("This is not an undersong project: it isn't JSON")
  }
  const from = fields(value, 'The project')
  if (from.format !== 'undersong') throw new Error('This is not an undersong project')
  const version = number(from, 'version', 'The project')
  if (version > PROJECT_VERSION) throw new Error('This project was made with a newer version of undersong')
  if (version < OLDEST_VERSION) throw new Error('This project was made with an older version of undersong, and this one can\'t read it')
  const project: Project = {
    assets: list(from, 'assets', 'The project', readAsset),
    cues: list(from, 'cues', 'The project', readCue),
    ...(from.sources === undefined ? {} : { sources: list(from, 'sources', 'The project', readSource) }),
    ...optional(from, 'credits', 'The project', text),
  }
  insist(validateProject(project), "The project can't be used.")
  return project
}
