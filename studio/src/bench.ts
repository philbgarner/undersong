// The bench is simpler than a cue: every stem plays always, never, or while the player is in one area. An area either
// adds its stems to the others, or its stems take the place of what played.
import { patternSeconds, PRESETS, removeTrack, usedStems, type Composition, type Pattern } from '../../src/synth/index.ts'
import {
  addRule, addSection, addState, addStem, createCue, DEFAULT_ECHO, DEFAULT_REVERB, FILTER_HERTZ, fitLength, parseProject, serializeProject, uniqueFileName, uniqueId, type Cue,
  type Echo, type Filters, type Project, type Quantize, type Reverb, type Stem,
} from '../../src/index.ts'

/** Its number, from "1". A game's areas go by it, so it never changes. */
export type Area = `${number}`
export type Plays = 'always' | 'never' | Area

/** The first `count` areas. */
export const areaList = (count: number): Area[] => Array.from({ length: count }, (_, i): Area => `${i + 1}`)

export interface BenchStem {
  /** Also the id of its audio. */
  id: string
  /** What the user calls it. Can be empty: stemLabel has something to show. */
  name: string
  /** The name of the file it came from. A loop that was made here has none. */
  file?: string
  /** Of its audio, in seconds. */
  duration: number
  volume: number
  plays: Plays
  /** How much of it goes into the echo and the reverb, from 0 to 1. */
  echo: number
  reverb: number
  /** In hertz. Left out: nothing is cut. */
  lowCut?: number
  highCut?: number
  /** The notes of a loop that was made here. */
  pattern?: Pattern
  /** The stems it plays, and when. Which of them wait for an area is not in here: that follows from their own `plays`. */
  composition?: Composition
}

type Named = Pick<BenchStem, 'name' | 'file' | 'pattern' | 'composition'>

/** Whether its sound is made here, from notes or from other stems. */
export const isMade = ({ pattern, composition }: Pick<BenchStem, 'pattern' | 'composition'>) => Boolean(pattern ?? composition)

/** What a stem plays: the instrument of a loop that was made here, or the name of its file. */
export function stemSource({ name, file, pattern, composition }: Named): string {
  if (composition) return 'Composition'
  if (!pattern) return file ?? name
  const { instrument, preset } = pattern
  if (instrument?.wave === 'own' && instrument.tone) return `Own: ${instrument.tone.name}`
  return PRESETS.find(({ id }) => id === preset)?.name ?? 'Own sound'
}

/** What to call a stem, also when its name was left empty. */
export const stemLabel = (stem: Named) => stem.name.trim() || stemSource(stem)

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
  echo: Echo
  reverb: Reverb
  stems: readonly BenchStem[]
}

/** Layers come and go gently. A loop has to be there at its first beat. */
export const MODE_FADE: Readonly<Record<Mode, number>> = { layers: 0.5, loops: 0.02 }

export const EMPTY_BENCH: Bench = {
  name: 'My music', credits: '', mode: 'layers', bpm: 120, beatsPerBar: 4, bars: 4, quantize: 'bar', fade: MODE_FADE.layers, areas: 4,
  echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB, stems: [],
}

/** The first stem always plays, and every next one gets the next area. */
export const defaultPlays = (index: number): Plays => (index === 0 ? 'always' : `${index}`)

/** How many areas these stems need, and no fewer than `least`. */
export const areasFor = (stems: readonly Pick<BenchStem, 'plays'>[], least: number) =>
  Math.max(least, ...stems.map(({ plays }) => (plays === 'always' || plays === 'never' ? 0 : Number(plays))))

const areaId = (area: Area) => `area-${area}`

const isDefault = <T extends object>(value: T, standard: T) => JSON.stringify(value) === JSON.stringify(standard)

export function benchCue(bench: Bench): Cue {
  const { echo, reverb } = bench
  return {
    ...(bench.mode === 'loops' ? loopsCue(bench) : layersCue(bench)),
    ...(isDefault(echo, DEFAULT_ECHO) ? {} : { echo }),
    ...(isDefault(reverb, DEFAULT_REVERB) ? {} : { reverb }),
  }
}

/** Only the filters that take something away. */
const filtersOf = ({ lowCut = FILTER_HERTZ.min, highCut = FILTER_HERTZ.max }: { lowCut?: number | undefined; highCut?: number | undefined }): Filters => ({
  ...(lowCut > FILTER_HERTZ.min ? { lowCut } : {}),
  ...(highCut < FILTER_HERTZ.max ? { highCut } : {}),
})

export const hasEffects = (stem: BenchStem) => stem.echo > 0 || stem.reverb > 0 || Object.keys(filtersOf(stem)).length > 0

/** The composition as the engine plays it: a stem of an area is heard in it only while that area is on. */
const liveComposition = (composition: Composition, stems: readonly BenchStem[]): Composition => ({
  ...composition,
  tracks: composition.tracks.map((track) => {
    const plays = stems.find(({ id }) => id === track.stem)?.plays ?? 'never'
    return plays === 'always' || plays === 'never' ? track : { ...track, states: [areaId(plays)] }
  }),
})

const cueStem = ({ id, name, volume, echo, reverb, lowCut, highCut, composition }: BenchStem, stems: readonly BenchStem[], section?: string): Stem => ({
  id, name, volume,
  ...(composition ? { composition: liveComposition(composition, stems) } : { assetId: id }),
  ...filtersOf({ lowCut, highCut }),
  ...(section === undefined ? {} : { section }),
  ...(echo > 0 ? { echo } : {}),
  ...(reverb > 0 ? { reverb } : {}),
})

/** The bench as it is heard while one loop is edited: that loop always plays, with what is heard along with it, or alone. */
export function editingBench(bench: Bench, id: string, withOthers: boolean): Bench {
  const place = bench.stems.find((stem) => stem.id === id)?.plays
  const others = (plays: Plays): Plays => {
    if (!withOthers) return 'never'
    // Loops that take each other's place are never heard together, only those of one place.
    if (bench.mode === 'loops') return plays === place && plays !== 'never' ? 'always' : 'never'
    return plays
  }
  return {
    ...bench,
    mode: 'layers',
    stems: bench.stems.map((stem) => ({
      ...stem,
      plays: stem.id === id ? 'always' : others(stem.plays),
      // It is heard by itself, not only in the bars that a composition gives it.
      ...(stem.composition ? { composition: removeTrack(stem.composition, id) } : {}),
    })),
  }
}

/** The bench at another tempo or with other notes: the loops made here are as long as their bars then. */
export const withDurations = (bench: Bench): Bench => ({
  ...bench,
  stems: bench.stems.map((stem) => {
    const made = stem.pattern ?? stem.composition
    const duration = made ? patternSeconds(made, bench) : stem.duration
    return duration === stem.duration ? stem : { ...stem, duration }
  }),
})

/** Adds a copy of a stem right below it, with a name of its own. Its audio needs the new id too. */
export function withCopy(bench: Bench, id: string, copyId: string): Bench {
  const at = bench.stems.findIndex((stem) => stem.id === id)
  const stem = bench.stems[at]
  if (!stem) return bench
  const names = new Set(bench.stems.map(stemLabel))
  // "Bass" and "Bass 2" both lead to "Bass 3".
  const base = stemLabel(stem).replace(/\.\w+$/, '').replace(/ \d+$/, '')
  let n = 2
  while (names.has(`${base} ${n}`)) n++
  return { ...bench, stems: [...bench.stems.slice(0, at + 1), { ...stem, id: copyId, name: `${base} ${n}` }, ...bench.stems.slice(at + 1)] }
}

/** The compositions that play a stem somewhere. */
export const compositionsWith = ({ stems }: Pick<Bench, 'stems'>, id: string) =>
  stems.filter(({ composition }) => composition && usedStems(composition).includes(id))

/** Takes out a stem, also from the compositions that play it. */
export const withoutStem = (bench: Bench, id: string): Bench => ({
  ...bench,
  stems: bench.stems.filter((stem) => stem.id !== id)
    .map((stem) => (stem.composition ? { ...stem, composition: removeTrack(stem.composition, id) } : stem)),
})

/** Pairs of compositions that can be heard together and have some of the same stems: those are then heard twice. */
export function doubled({ mode, stems }: Pick<Bench, 'mode' | 'stems'>): { pair: [BenchStem, BenchStem]; both: BenchStem[] }[] {
  const together = (a: Plays, b: Plays) =>
    a !== 'never' && b !== 'never' && (mode === 'layers' || a === b)
  const mixes = stems.filter(({ composition }) => composition)
  return mixes.flatMap((one, i) => mixes.slice(i + 1).flatMap((other) => {
    if (!together(one.plays, other.plays)) return []
    const both = stems.filter(({ id }) => [one, other].every(({ composition }) => composition && usedStems(composition).includes(id)))
    return both.length > 0 ? [{ pair: [one, other] as [BenchStem, BenchStem], both }] : []
  }))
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
      for (const stem of own) cue = addStem(cue, cueStem(stem, stems, id))
    }
    cue = addState(cue, { id, name, ...(own.length > 0 ? { section: id } : {}) })
    if (plays !== 'always') cue = addRule(cue, { on: 'enter', off: 'leave', target: plays, state: id, quantize, fade })
  }
  // Silent, but still shown.
  for (const stem of stems) if (stem.plays === 'never') cue = addStem(cue, cueStem(stem, stems))
  return { ...cue, initial: 'always' }
}

function layersCue({ stems, areas, quantize, fade, bpm, beatsPerBar, bars }: Bench): Cue {
  const mixOf = (plays: Plays) => Object.fromEntries(stems.filter((stem) => stem.plays === plays).map(({ id }) => [id, 1]))
  let cue = createCue({ id: 'bench', name: 'Bench', bpm, beatsPerBar, bars })
  for (const stem of stems) cue = addStem(cue, cueStem(stem, stems))
  cue = { ...addState(cue, { id: 'always', name: 'Always', mix: mixOf('always') }), initial: 'always' }
  for (const area of areaList(areas)) {
    cue = addState(cue, { id: areaId(area), name: `Area ${area}`, mix: mixOf(area) })
    cue = addRule(cue, { on: 'enter', off: 'leave', target: area, state: areaId(area), quantize, fade })
  }
  return cue
}

/** The bench as it is saved. `endings` has what comes after the name of a loop that was made here, such as ".ogg", by its id. */
export function benchProject(bench: Bench, endings: ReadonlyMap<string, string> = new Map()): Project {
  const files: string[] = []
  // A composition is in the cue. It has no sound of its own.
  const assets = bench.stems.filter(({ composition }) => !composition).map((stem) => {
    const { id, pattern } = stem
    // A file keeps its own name, whatever the stem is called.
    const file = uniqueFileName(isMade(stem) ? stemLabel(stem) + (endings.get(id) ?? '') : stemSource(stem), files)
    files.push(file)
    return { id, file, ...(pattern ? { pattern } : {}) }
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
  const stems = cue.stems.map(({ id, name, volume, section, echo = 0, reverb = 0, lowCut, highCut, composition: live }): BenchStem => {
    const composition = live && { ...live, tracks: live.tracks.map(({ stem, volume, bars }) => ({ stem, volume, bars })) }
    const { pattern, file } = project.assets.find((asset) => asset.id === id) ?? {}
    return { id, name, volume, duration: composition ? patternSeconds(composition, cue) : (durations.get(id) ?? 0), plays: placeOf(id, section), echo, reverb, ...filtersOf({ lowCut, highCut }), ...(pattern ? { pattern } : composition ? { composition } : { file }) }
  })
  const { quantize = 'bar', fade = MODE_FADE[mode] } = cue.rules[0] ?? {}
  const bench: Bench = {
    name, credits: project.credits ?? '', mode, bpm, beatsPerBar, bars, quantize, fade, areas, stems,
    echo: cue.echo ?? DEFAULT_ECHO, reverb: cue.reverb ?? DEFAULT_REVERB,
  }
  // Whatever got lost on the way would be lost for good at the next save.
  const inOrder = (one: Project) => {
    const [only] = parseProject(serializeProject(one)).cues
    const { echo = DEFAULT_ECHO, reverb = DEFAULT_REVERB, stems = [], ...rest } = only ?? {}
    // What is left out is the same as the default written out.
    const all = stems.map(({ echo: sent = 0, reverb: wet = 0, lowCut, highCut, ...stem }) => ({ ...stem, sent, wet, cuts: filtersOf({ lowCut, highCut }) })).sort((a, b) => (a.id < b.id ? -1 : 1))
    return JSON.stringify({ ...rest, id: '', echo, reverb, stems: all })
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
