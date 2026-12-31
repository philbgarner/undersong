import type { Cue, Echo, MixState, Reverb, Rule, Section, Stem } from './types.ts'
import { validateComposition, type Composition } from '../synth/composition.ts'
import { INSTRUMENT_RANGES } from '../synth/presets.ts'
import { validatePattern } from '../synth/pattern.ts'
import type { Chords, Drum, Instrument, Note, NoteEffect, Pattern, PlacedChord, Tone } from '../synth/types.ts'
import { validateCue } from './validate.ts'

export const PROJECT_VERSION = 1

/** A sound that stems use, by its id. */
export interface Asset {
  id: string
  /** Its file name, without a folder. No two assets have the same. */
  file: string
  /** The notes it was made from, for a sound that was made here. */
  pattern?: Pattern
  /** The other sounds it was mixed from, and when each is heard. */
  composition?: Composition
}

/** Everything but the audio itself: what `project.json` holds, and what a game needs next to its own sounds. */
export interface Project {
  assets: readonly Asset[]
  cues: readonly Cue[]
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
export function validateProject({ assets, cues }: Project): string[] {
  const problems: string[] = []
  const ids = new Set<string>()
  const files: string[] = []
  // A composition of compositions could end up in itself.
  const playable = new Set(assets.filter(({ composition }) => !composition).map(({ id }) => id))
  for (const { id, file, pattern, composition } of assets) {
    if (ids.has(id)) problems.push(`Two sounds have the id "${id}"`)
    if (file !== uniqueFileName(file, [])) problems.push(`"${file}" can't be a file name`)
    else if (file !== uniqueFileName(file, files)) problems.push(`Two sounds have the file name "${file}"`)
    if (pattern) problems.push(...validatePattern(pattern).map((problem) => `${file}: ${problem}`))
    if (composition) problems.push(...validateComposition(composition, playable).map((problem) => `${file}: ${problem}`))
    if (composition && pattern) problems.push(`${file}: a sound can't be made from both notes and other sounds`)
    ids.add(id)
    files.push(file)
  }
  const cueIds = new Set<string>()
  for (const cue of cues) {
    if (cueIds.has(cue.id)) problems.push(`Two cues have the id "${cue.id}"`)
    cueIds.add(cue.id)
    problems.push(...validateCue(cue).map((problem) => `${cue.name}: ${problem}`))
    for (const { name, assetId } of cue.stems) {
      if (!ids.has(assetId)) problems.push(`${cue.name}: stem "${name}" uses the sound "${assetId}", which doesn't exist`)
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
  const { assets, cues, credits } = project
  return `${JSON.stringify({ format: 'undersong', version: PROJECT_VERSION, credits, assets, cues }, null, 2)}\n`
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

const readStem = (from: Fields, where: string): Stem => ({
  id: text(from, 'id', where),
  name: text(from, 'name', where),
  assetId: text(from, 'assetId', where),
  volume: number(from, 'volume', where),
  ...optional(from, 'section', where, text),
  ...optional(from, 'lowCut', where, number),
  ...optional(from, 'highCut', where, number),
  ...optional(from, 'echo', where, number),
  ...optional(from, 'reverb', where, number),
})

const readEcho = (from: Fields, key: string, where: string): Echo => {
  const echo = fields(from[key], `${where}, ${key}`)
  return { beats: number(echo, 'beats', `${where}, ${key}`), repeat: number(echo, 'repeat', `${where}, ${key}`) }
}

const readReverb = (from: Fields, key: string, where: string): Reverb => ({
  seconds: number(fields(from[key], `${where}, ${key}`), 'seconds', `${where}, ${key}`),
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
  ...optional(from, 'echo', where, readEcho),
  ...optional(from, 'reverb', where, readReverb),
})

const INSTRUMENT_NUMBERS = Object.keys(INSTRUMENT_RANGES) as (keyof typeof INSTRUMENT_RANGES)[]

function readTone(from: Fields, key: string, where: string): Tone {
  const tone = fields(from[key], `${where}, ${key}`)
  return { name: text(tone, 'name', where), cycles: number(tone, 'cycles', where), data: text(tone, 'data', where) }
}

function readInstrument(from: Fields, key: string, where: string): Instrument {
  const place = `${where}, ${key}`
  const instrument = fields(from[key], place)
  const numbers = Object.fromEntries(INSTRUMENT_NUMBERS.map((name) => [name, number(instrument, name, place)]))
  // An unknown wave is refused by validatePattern, as is an unknown scale.
  return { ...numbers, wave: text(instrument, 'wave', place), ...optional(instrument, 'tone', place, readTone) } as unknown as Instrument
}

const readDrum = (from: Fields, where: string): Drum => ({
  name: text(from, 'name', where),
  pitch: number(from, 'pitch', where),
  instrument: readInstrument(from, 'instrument', where),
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
    echo: number(from, 'echo', where),
    reverb: number(from, 'reverb', where),
    ...optional(from, 'chords', where, readChords),
    notes: list(from, 'notes', where, readNote),
  }
}

function readComposition(asset: Fields, key: string, asWhere: string): Composition {
  const where = `${asWhere}, ${key}`
  const from = fields(asset[key], where)
  const readTrack = (track: Fields, place: string) => {
    const { bars } = track
    if (!Array.isArray(bars) || !bars.every((bar) => typeof bar === 'number')) throw new Error(`${place} has no list of numbers "bars"`)
    return { asset: text(track, 'asset', place), volume: number(track, 'volume', place), bars: bars as number[] }
  }
  return { bars: number(from, 'bars', where), tracks: list(from, 'tracks', where, readTrack) }
}

const readAsset = (from: Fields, where: string): Asset => ({
  id: text(from, 'id', where),
  file: text(from, 'file', where),
  ...optional(from, 'pattern', where, readPattern),
  ...optional(from, 'composition', where, readComposition),
})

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
  if (version !== PROJECT_VERSION) throw new Error(`Unknown project version ${version}`)
  const project: Project = {
    assets: list(from, 'assets', 'The project', readAsset),
    cues: list(from, 'cues', 'The project', readCue),
    ...optional(from, 'credits', 'The project', text),
  }
  insist(validateProject(project), "The project can't be used.")
  return project
}
