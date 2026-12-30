// The bench is simpler than a cue: every stem plays always, never, or while the player is in one area. An area either
// adds its stems to the others, or its stems take the place of what played.
import {
  addRule, addSection, addState, addStem, createCue, fitLength, parseProject, serializeProject, uniqueFileName, uniqueId, type Cue,
  type Project, type Quantize,
} from '../../src/index.ts'

/** Its number, from "1". A game's areas go by it, so it never changes. */
export type Area = `${number}`
export type Plays = 'always' | 'never' | Area

/** The first `count` areas. */
export const areaList = (count: number): Area[] => Array.from({ length: count }, (_, i): Area => `${i + 1}`)

export interface BenchStem {
  /** Also the id of its audio. */
  id: string
  name: string
  /** Of its audio, in seconds. */
  duration: number
  volume: number
  plays: Plays
}

export type Mode = 'layers' | 'loops'

export interface Bench {
  name: string
  /** Who made the music, in the composer's own words. */
  credits: string
  mode: Mode
  bpm: number
  beatsPerBar: number
  bars: number
  quantize: Quantize
  /** In seconds. */
  fade: number
  /** How many areas there are. */
  areas: number
  stems: readonly BenchStem[]
}

/** Layers come and go gently. A loop has to be there at its first beat. */
export const MODE_FADE: Readonly<Record<Mode, number>> = { layers: 0.5, loops: 0.02 }

export const EMPTY_BENCH: Bench = {
  name: 'My music', credits: '', mode: 'layers', bpm: 120, beatsPerBar: 4, bars: 4, quantize: 'bar', fade: MODE_FADE.layers, areas: 4, stems: [],
}

/** The first stem always plays, and every next one gets the next area. */
export const defaultPlays = (index: number): Plays => (index === 0 ? 'always' : `${index}`)

/** How many areas these stems need, and no fewer than `least`. */
export const areasFor = (stems: readonly Pick<BenchStem, 'plays'>[], least: number) =>
  Math.max(least, ...stems.map(({ plays }) => (plays === 'always' || plays === 'never' ? 0 : Number(plays))))

const areaId = (area: Area) => `area-${area}`

export function benchCue(bench: Bench): Cue {
  return bench.mode === 'loops' ? loopsCue(bench) : layersCue(bench)
}

/** Every place is a section, with the stems that play there. An area without stems changes nothing. */
function loopsCue({ stems, areas, quantize, fade, bpm, beatsPerBar, bars }: Bench): Cue {
  let cue = createCue({ id: 'bench', name: 'Bench', bpm, beatsPerBar, bars })
  for (const plays of ['always', ...areaList(areas)] as const) {
    const own = stems.filter((stem) => stem.plays === plays)
    const id = plays === 'always' ? plays : areaId(plays)
    const name = plays === 'always' ? 'Always' : `Area ${plays}`
    if (own.length > 0) {
      const length = Math.max(...own.map((stem) => fitLength({ bpm, beatsPerBar }, stem.duration).bars))
      cue = addSection(cue, { id, name, bars: length })
      for (const stem of own) cue = addStem(cue, { id: stem.id, name: stem.name, volume: stem.volume, assetId: stem.id, section: id })
    }
    cue = addState(cue, { id, name, ...(own.length > 0 ? { section: id } : {}) })
    if (plays !== 'always') cue = addRule(cue, { on: 'enter', off: 'leave', target: plays, state: id, quantize, fade })
  }
  // Silent, but still shown.
  for (const { id, name, volume, plays } of stems) if (plays === 'never') cue = addStem(cue, { id, name, volume, assetId: id })
  return { ...cue, initial: 'always' }
}

function layersCue({ stems, areas, quantize, fade, bpm, beatsPerBar, bars }: Bench): Cue {
  const mixOf = (plays: Plays) => Object.fromEntries(stems.filter((stem) => stem.plays === plays).map(({ id }) => [id, 1]))
  let cue = createCue({ id: 'bench', name: 'Bench', bpm, beatsPerBar, bars })
  for (const { id, name, volume } of stems) cue = addStem(cue, { id, name, volume, assetId: id })
  cue = { ...addState(cue, { id: 'always', name: 'Always', mix: mixOf('always') }), initial: 'always' }
  for (const area of areaList(areas)) {
    cue = addState(cue, { id: areaId(area), name: `Area ${area}`, mix: mixOf(area) })
    cue = addRule(cue, { on: 'enter', off: 'leave', target: area, state: areaId(area), quantize, fade })
  }
  return cue
}

/** The bench as it is saved. */
export function benchProject(bench: Bench): Project {
  const files: string[] = []
  const assets = bench.stems.map(({ id, name }) => {
    const file = uniqueFileName(name, files)
    files.push(file)
    return { id, file }
  })
  const cue = { ...benchCue(bench), id: uniqueId(bench.name, []), name: bench.name }
  return { assets, cues: [cue], ...(bench.credits.trim() ? { credits: bench.credits } : {}) }
}

/** The bench a project was saved from. `durations` has the length of each asset. Throws when it holds more than a bench can show. */
export function projectBench(project: Project, durations: ReadonlyMap<string, number>): Bench {
  const [cue] = project.cues
  if (!cue || project.cues.length > 1) throw new Error('The studio opens only projects with one piece of music')
  const { name, bpm, beatsPerBar, bars } = cue
  const mode: Mode = cue.sections?.length ? 'loops' : 'layers'
  const areas = cue.states.filter((state) => /^area-\d+$/.test(state.id)).length
  const placeOf = (stem: string, section: string | undefined): Plays => {
    const place = mode === 'loops' ? section : cue.states.find((state) => Object.hasOwn(state.mix, stem))?.id
    return place === 'always' ? place : (areaList(areas).find((area) => areaId(area) === place) ?? 'never')
  }
  const stems = cue.stems.map(({ id, name, volume, section }) => ({
    id, name, volume, duration: durations.get(id) ?? 0, plays: placeOf(id, section),
  }))
  const { quantize = 'bar', fade = MODE_FADE[mode] } = cue.rules[0] ?? {}
  const bench: Bench = { name, credits: project.credits ?? '', mode, bpm, beatsPerBar, bars, quantize, fade, areas, stems }
  // Whatever got lost on the way would be lost for good at the next save.
  const inOrder = (one: Project) => {
    const [only] = parseProject(serializeProject(one)).cues
    return JSON.stringify({ ...only, id: '', stems: [...(only?.stems ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1)) })
  }
  if (inOrder(benchProject(bench)) !== inOrder(project)) throw new Error('It has rules or states that the studio can\'t show yet')
  return bench
}

const AUDIO_NAME = /\.(ogg|oga|opus|mp3|wav|flac|m4a|aac|webm)$/i

export function audioFiles(files: Iterable<File>): File[] {
  return [...files]
    .filter((file) => file.type.startsWith('audio/') || AUDIO_NAME.test(file.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}
