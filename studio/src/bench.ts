// The bench is simpler than a cue: every stem plays always, never, only as a part of arrangements, while the player is in one
// area, or while the player isn't. An area either adds its stems to the others, or its stems take the place of what played.
import { hasSend, patternSeconds, PRESETS, removeTrack, usedStems, type Arrangement, type Pattern } from '../../src/synth/index.ts'
import {
  addRule, addSection, addState, addStem, createCue, DEFAULT_ECHO, DEFAULT_REVERB, FILTER_HERTZ, fitLength, parseProject, serializeProject, uniqueFileName, uniqueId, type Cue,
  type Echo, type Filters, type Project, type Quantize, type Reverb, type Stem,
} from '../../src/index.ts'

/** Its number, from "1". A game's areas go by it, so it never changes. */
export type Area = `${number}`
/**
 * When a stem plays. In an arrangement, one that plays always or in 'arrangement' follows that, one of an area waits for the area
 * there too, and one that never plays is silent there too. 'arrangement' is not for arrangements themselves. 'not-1' is silent in
 * area 1. If arrangements have such a stem, it plays only in them, and otherwise by itself.
 */
export type Plays = 'always' | 'never' | 'arrangement' | Area | `not-${Area}`

const isNot = (plays: Plays): plays is `not-${Area}` => plays.startsWith('not-')
/** The area it waits for. */
const areaOf = (plays: Plays): Area | null => (plays === 'always' || plays === 'never' || plays === 'arrangement' || isNot(plays) ? null : plays)
/** The area that it is silent in. */
const awayFrom = (plays: Plays): Area | null => (isNot(plays) ? (plays.slice('not-'.length) as Area) : null)
/** Whether it waits for an area. */
export const isInArea = (plays: Plays) => areaOf(plays) !== null
/** Whether it is silent in an area. */
export const isOutOfArea = isNot

export function playsLabel(plays: Plays): string {
  if (plays === 'arrangement') return 'in arrangement'
  const [area, away] = [areaOf(plays), awayFrom(plays)]
  return area ? `in area ${area}` : away ? `not in area ${away}` : plays
}

/** The first `count` areas. */
export const areaList = (count: number): Area[] => Array.from({ length: count }, (_, i): Area => `${i + 1}`)

export interface BenchStem {
  /** Also the id of its audio, unless `asset` says another. */
  id: string
  /** What the user calls it. Can be empty: stemLabel has something to show. */
  name: string
  /** The name of the file it came from. A loop that was made here has none. */
  file?: string
  /** The audio it shares with other stems: of a copy, or of a loop that is cut out of a file. */
  asset?: string
  /** Where its loop begins in that audio, in seconds, for one that is cut out of it. Such a loop always has `bars`. */
  from?: number
  /** Of its audio, in seconds. */
  duration: number
  /** How many bars the loop of its file has, where that isn't worked out from the length. The rest is its tail. */
  bars?: number
  volume: number
  plays: Plays
  /** Of a loop that was made here, these are in its pattern: see effectsOf. */
  echo: Echo
  reverb: Reverb
  /** In hertz. Left out: nothing is cut. */
  lowCut?: number
  highCut?: number
  /** The notes of a loop that was made here. */
  pattern?: Pattern
  /** The stems it plays, and when. Which of them wait for an area is not in here: that follows from their own `plays`. */
  arrangement?: Arrangement
}

type Named = Pick<BenchStem, 'name' | 'file' | 'pattern' | 'arrangement'>

/** Whether its sound is made here, from notes or from other stems. */
export const isMade = ({ pattern, arrangement }: Pick<BenchStem, 'pattern' | 'arrangement'>) => Boolean(pattern ?? arrangement)

/** Whether it is a loop that is cut out of a file. */
export const isCut = ({ from }: Pick<BenchStem, 'from'>) => from !== undefined

/** The id of the audio it plays. */
export const assetOf = ({ id, asset }: Pick<BenchStem, 'id' | 'asset'>) => asset ?? id

/** The ids that a new stem can't have: its audio would take the place of another. */
export const takenIds = ({ stems }: Pick<Bench, 'stems'>) => stems.flatMap((stem) => [stem.id, assetOf(stem)])

/** The loops that are cut out of one file, from its start to its end. */
export const cutsFrom = ({ stems }: Pick<Bench, 'stems'>, asset: string) =>
  stems.filter((stem) => isCut(stem) && assetOf(stem) === asset).sort((a, b) => (a.from ?? 0) - (b.from ?? 0))

/** What a stem plays: the instrument of a loop that was made here, or the name of its file. */
export function stemSource({ name, file, pattern, arrangement }: Named): string {
  if (arrangement) return 'Arrangement'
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
  stems: readonly BenchStem[]
}

/** Layers come and go gently. A loop has to be there at its first beat. */
export const MODE_FADE: Readonly<Record<Mode, number>> = { layers: 0.5, loops: 0.02 }

export const EMPTY_BENCH: Bench = {
  name: 'My music', credits: '', mode: 'layers', bpm: 120, beatsPerBar: 4, bars: 4, quantize: 'bar', fade: MODE_FADE.layers, areas: 4,
  stems: [],
}

/** The first stem always plays, and every next one gets the next area. */
export const defaultPlays = (index: number): Plays => (index === 0 ? 'always' : `${index}`)

/** How many areas these stems need, and no fewer than `least`. */
export const areasFor = (stems: readonly Pick<BenchStem, 'plays'>[], least: number) =>
  Math.max(least, ...stems.map(({ plays }) => Number(areaOf(plays) ?? awayFrom(plays) ?? 0)))

const areaId = (area: Area) => `area-${area}`

export const benchCue = (bench: Bench): Cue => (bench.mode === 'loops' ? loopsCue(bench) : layersCue(bench))

/** The echo and reverb of a stem. A loop that was made here has them in its sound, the others get them while they play. */
export const effectsOf = ({ pattern, echo, reverb }: Pick<BenchStem, 'pattern' | 'echo' | 'reverb'>): { echo: Echo; reverb: Reverb } =>
  pattern ? { echo: pattern.echo, reverb: pattern.reverb } : { echo, reverb }

export const withEffects = (stem: BenchStem, change: Partial<{ echo: Echo; reverb: Reverb }>): BenchStem =>
  stem.pattern ? { ...stem, pattern: { ...stem.pattern, ...change } } : { ...stem, ...change }

/** Sets the echo and the room of every stem like those of one. How much goes in stays as it was. */
export function shareEffects(bench: Bench, id: string): Bench {
  const from = bench.stems.find((stem) => stem.id === id)
  if (!from) return bench
  const { echo, reverb } = effectsOf(from)
  return {
    ...bench,
    stems: bench.stems.map((stem) => {
      const own = effectsOf(stem)
      return withEffects(stem, { echo: { ...echo, amount: own.echo.amount }, reverb: { ...reverb, amount: own.reverb.amount } })
    }),
  }
}

/** What is heard while working: never saved, and no game knows of it. */
export interface Listening {
  muted: ReadonlySet<string>
  /** While there are any, only these are heard. */
  soloed: ReadonlySet<string>
}

/** A click on solo makes that the only one, or ends it. With `isMore` it joins the others, or leaves them. */
export function withSolo<T>(soloed: ReadonlySet<T>, one: T, isMore: boolean): ReadonlySet<T> {
  if (isMore) return new Set(soloed.has(one) ? [...soloed].filter((other) => other !== one) : [...soloed, one])
  return soloed.has(one) && soloed.size === 1 ? new Set() : new Set([one])
}

/** The bench as it is heard with that. An arrangement is heard for the sake of a stem in it, and one that is soloed with all of its stems. */
export function listenedBench(bench: Bench, { muted, soloed }: Listening): Bench {
  if (muted.size + soloed.size === 0) return bench
  const isHeard = (id: string, ...also: string[]) => !muted.has(id) && (soloed.size === 0 || [id, ...also].some((one) => soloed.has(one)))
  return {
    ...bench,
    stems: bench.stems.map((stem) => {
      const { id, arrangement } = stem
      if (!arrangement) return isHeard(id) ? stem : { ...stem, volume: 0 }
      return {
        ...stem,
        volume: isHeard(id, ...arrangement.tracks.map((track) => track.stem)) ? stem.volume : 0,
        arrangement: { ...arrangement, tracks: arrangement.tracks.map((track) => (isHeard(track.stem, id) ? track : { ...track, volume: 0 })) },
      }
    }),
  }
}

/** Only the filters that take something away. */
const filtersOf = ({ lowCut = FILTER_HERTZ.min, highCut = FILTER_HERTZ.max }: { lowCut?: number | undefined; highCut?: number | undefined }): Filters => ({
  ...(lowCut > FILTER_HERTZ.min ? { lowCut } : {}),
  ...(highCut < FILTER_HERTZ.max ? { highCut } : {}),
})

const hasWet = (stem: BenchStem) => {
  const { pattern } = stem
  return pattern ? hasSend(pattern, 'echo') || hasSend(pattern, 'reverb') : Object.values(effectsOf(stem)).some(({ amount }) => amount > 0)
}

export const hasEffects = (stem: BenchStem) => hasWet(stem) || Object.keys(filtersOf(stem)).length > 0

/**
 * The arrangement as the engine plays it: a stem of an area is heard in it only while that area is on, or only while it isn't, and one that
 * never plays not at all.
 */
const liveArrangement = (arrangement: Arrangement, stems: readonly BenchStem[]): Arrangement => ({
  ...arrangement,
  tracks: arrangement.tracks.map((track) => {
    const plays = stems.find(({ id }) => id === track.stem)?.plays ?? 'never'
    const area = areaOf(plays)
    const away = awayFrom(plays)
    if (away) return { ...track, except: [areaId(away)] }
    return area ? { ...track, states: [areaId(area)] } : plays === 'never' ? { ...track, states: [] } : track
  }),
})

const cueStem = ({ id, asset = id, from, name, bars, volume, echo, reverb, lowCut, highCut, pattern, arrangement }: BenchStem, stems: readonly BenchStem[], section?: string): Stem => ({
  id, name, volume,
  ...(arrangement ? { arrangement: liveArrangement(arrangement, stems) } : { assetId: asset }),
  // The file of a loop that was made here has its tail after these.
  ...(pattern ? { bars: pattern.bars } : bars === undefined ? {} : { bars }),
  ...(from === undefined ? {} : { from }),
  ...filtersOf({ lowCut, highCut }),
  ...(section === undefined ? {} : { section }),
  ...(echo.amount > 0 ? { echo } : {}),
  ...(reverb.amount > 0 ? { reverb } : {}),
})

/** The bench as it is heard while one loop is edited: that loop always plays, with what is heard along with it, or alone. */
export function editingBench(bench: Bench, id: string, withOthers: boolean): Bench {
  const place = bench.stems.find((stem) => stem.id === id)?.plays
  const others = ({ plays, arrangement }: BenchStem): Plays => {
    // Not by itself, but an arrangement that is heard still has it.
    const quiet = arrangement || plays === 'never' ? 'never' : 'arrangement'
    if (!withOthers) return quiet
    if (bench.mode === 'layers' || plays === 'never') return plays
    // This one goes on while the others take each other's place. No area is on here, so its own has to be ruled out.
    if (isNot(plays)) return awayFrom(plays) === place ? 'never' : plays
    if (plays === 'always' && place && isNot(place)) return plays
    // Loops that take each other's place are never heard together, only those of one place.
    return plays === place && plays !== 'arrangement' ? 'always' : isInArea(plays) ? 'never' : quiet
  }
  return {
    ...bench,
    mode: 'layers',
    stems: bench.stems.map((stem) => ({
      ...stem,
      plays: stem.id === id ? 'always' : others(stem),
      // It is heard by itself, not only in the bars that an arrangement gives it.
      ...(stem.arrangement ? { arrangement: removeTrack(stem.arrangement, id) } : {}),
    })),
  }
}

/** The stem that plays a whole file while loops are cut out of it. No other can have this id. */
const WHOLE = ' whole'

/** The bench as it is heard while loops are cut out of a file: only that file, from its first beat on. */
export const cuttingBench = (bench: Bench, asset: string, from: number, bars: number): Bench => ({
  ...bench, mode: 'layers', bars,
  stems: [
    ...bench.stems.map((stem): BenchStem => ({ ...stem, plays: 'never' })),
    { id: WHOLE, name: WHOLE, asset, from, bars, duration: 0, volume: 1, plays: 'always', echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB },
  ],
})

/**
 * Adds a loop that is cut out of the file of a stem, right below that and the loops before it. It waits to be put into an arrangement. At the
 * first one, the file itself falls silent, as it is only what the loops are made of then, unless an arrangement plays it.
 */
export function withCut(bench: Bench, of: string, cut: { id: string; from: number; bars: number }): Bench {
  const source = bench.stems.find((stem) => stem.id === of)
  if (!source) return bench
  const asset = assetOf(source)
  const isFirst = cutsFrom(bench, asset).length === 0 && arrangementsWith(bench, of).length === 0
  const file = source.file ?? source.name
  const names = new Set(bench.stems.map(stemLabel))
  const base = file.replace(/\.\w+$/, '')
  let n = 1
  while (names.has(`${base} loop ${n}`)) n++
  const added: BenchStem = { name: `${base} loop ${n}`, file, asset, duration: 0, volume: source.volume, plays: 'arrangement', echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB, ...cut }
  const stems = bench.stems.map((stem): BenchStem => (stem.id === of && isFirst && !isCut(stem) ? { ...stem, plays: 'never' } : stem))
  const at = stems.map(assetOf).lastIndexOf(asset) + 1
  // The music was as long as the recording. Now it is as long as what is left to hear.
  const lengthOf = (stem: BenchStem) => stem.pattern?.bars ?? stem.arrangement?.bars ?? fitLength(bench, stem.duration, stem.bars).bars
  const isAsLong = isFirst && !isCut(source) && lengthOf(source) === bench.bars
  const bars = isAsLong ? Math.max(EMPTY_BENCH.bars, ...stems.filter(({ plays }) => plays !== 'never').map(lengthOf)) : bench.bars
  return withDurations({ ...bench, bars: Math.max(bars, cut.bars), stems: [...stems.slice(0, at), added, ...stems.slice(at)] })
}

/** The bench at another tempo or with other notes: the loops made here are as long as their bars then. */
export const withDurations = (bench: Bench): Bench => ({
  ...bench,
  stems: bench.stems.map((stem) => {
    const made = stem.pattern ?? stem.arrangement ?? (isCut(stem) && stem.bars ? { bars: stem.bars } : undefined)
    const duration = made ? patternSeconds(made, bench) : stem.duration
    return duration === stem.duration ? stem : { ...stem, duration }
  }),
})

/** Says how many bars the loop of a file has. Undefined: that is worked out from its length. */
export const withLoopBars = (bench: Bench, id: string, bars: number | undefined): Bench => ({
  ...bench,
  stems: bench.stems.map((stem) => {
    if (stem.id !== id) return stem
    const next = { ...stem }
    if (bars === undefined) delete next.bars
    else next.bars = bars
    return next
  }),
})

/** Adds a copy of a stem right below it, with a name of its own. What is made here is made again for it, and a file is shared. */
export function withCopy(bench: Bench, id: string, copyId: string): Bench {
  const at = bench.stems.findIndex((stem) => stem.id === id)
  const stem = bench.stems[at]
  if (!stem) return bench
  const names = new Set(bench.stems.map(stemLabel))
  // "Bass" and "Bass 2" both lead to "Bass 3".
  const base = stemLabel(stem).replace(/\.\w+$/, '').replace(/ \d+$/, '')
  let n = 2
  while (names.has(`${base} ${n}`)) n++
  return { ...bench, stems: [...bench.stems.slice(0, at + 1), { ...stem, ...(isMade(stem) ? {} : { asset: assetOf(stem) }), id: copyId, name: `${base} ${n}` }, ...bench.stems.slice(at + 1)] }
}

/** The arrangements that play a stem somewhere. */
export const arrangementsWith = ({ stems }: Pick<Bench, 'stems'>, id: string) =>
  stems.filter(({ arrangement }) => arrangement && usedStems(arrangement).includes(id))

/** The stems as they are listed: those that arrangements play are in there, in each of them, and the others stand by themselves. */
export function stemTree({ stems }: Pick<Bench, 'stems'>): { stem: BenchStem; inside: BenchStem[] }[] {
  const inside = ({ arrangement }: BenchStem) => {
    const used = new Set(arrangement ? usedStems(arrangement) : [])
    return stems.filter(({ id }) => used.has(id))
  }
  const all = stems.map((stem) => ({ stem, inside: inside(stem) }))
  const taken = new Set(all.flatMap((one) => one.inside))
  return all.filter(({ stem }) => !taken.has(stem))
}

/** Takes out a stem, also from the arrangements that play it. */
export const withoutStem = (bench: Bench, id: string): Bench => ({
  ...bench,
  stems: bench.stems.filter((stem) => stem.id !== id)
    .map((stem) => (stem.arrangement ? { ...stem, arrangement: removeTrack(stem.arrangement, id) } : stem)),
})

/** Pairs of arrangements that can be heard together and have some of the same stems: those are then heard twice. */
export function doubled({ mode, stems }: Pick<Bench, 'mode' | 'stems'>): { pair: [BenchStem, BenchStem]; both: BenchStem[] }[] {
  const together = (a: Plays, b: Plays) =>
    a !== 'never' && b !== 'never' && awayFrom(a) !== b && awayFrom(b) !== a && (mode === 'layers' || a === b || isNot(a) || isNot(b))
  const mixes = stems.filter(({ arrangement }) => arrangement)
  return mixes.flatMap((one, i) => mixes.slice(i + 1).flatMap((other) => {
    if (!together(one.plays, other.plays)) return []
    const both = stems.filter(({ id, plays }) => plays !== 'never' && [one, other].every(({ arrangement }) => arrangement && usedStems(arrangement).includes(id)))
    return both.length > 0 ? [{ pair: [one, other] as [BenchStem, BenchStem], both }] : []
  }))
}

/** That a stem never plays is said outright: one that nothing says anything about plays only in arrangements. */
const silenced = (stems: readonly BenchStem[]) =>
  Object.fromEntries(stems.filter(({ plays, arrangement }) => plays === 'never' && !arrangement).map(({ id }) => [id, 0]))

/** The stems that are silent in one area. */
const silentIn = (area: Area, stems: readonly BenchStem[]) =>
  Object.fromEntries(stems.filter(({ plays }) => awayFrom(plays) === area).map(({ id }) => [id, 0]))

/** Those play by themselves everywhere else, unless arrangements have them. */
const elsewhere = (stems: readonly BenchStem[]) =>
  Object.fromEntries(stems.filter(({ id, plays }) => isNot(plays) && arrangementsWith({ stems }, id).length === 0).map(({ id }) => [id, 1]))

/** Every place is a section, with the stems that play there. An area without stems changes nothing. */
function loopsCue({ stems, areas, quantize, fade, bpm, beatsPerBar, bars }: Bench): Cue {
  let cue = createCue({ id: 'bench', name: 'Bench', bpm, beatsPerBar, bars })
  for (const plays of ['always', ...areaList(areas)] as const) {
    const own = stems.filter((stem) => stem.plays === plays)
    const id = plays === 'always' ? plays : areaId(plays)
    const name = plays === 'always' ? 'Always' : `Area ${plays}`
    if (own.length > 0) {
      const length = Math.max(...own.map((stem) => fitLength({ bpm, beatsPerBar }, stem.duration, stem.bars).bars))
      cue = addSection(cue, { id, name, bars: length })
      for (const stem of own) cue = addStem(cue, cueStem(stem, stems, id))
    }
    cue = addState(cue, { id, name, mix: plays === 'always' ? { ...elsewhere(stems), ...silenced(stems) } : silentIn(plays, stems), ...(own.length > 0 ? { section: id } : {}) })
    if (plays !== 'always') cue = addRule(cue, { on: 'enter', off: 'leave', target: plays, state: id, quantize, fade })
  }
  // Silent but still shown, or not of one place.
  for (const stem of stems) if (stem.plays === 'never' || stem.plays === 'arrangement' || isNot(stem.plays)) cue = addStem(cue, cueStem(stem, stems))
  return { ...cue, initial: 'always' }
}

function layersCue({ stems, areas, quantize, fade, bpm, beatsPerBar, bars }: Bench): Cue {
  const mixOf = (plays: Plays) => Object.fromEntries(stems.filter((stem) => stem.plays === plays).map(({ id }) => [id, 1]))
  let cue = createCue({ id: 'bench', name: 'Bench', bpm, beatsPerBar, bars })
  for (const stem of stems) cue = addStem(cue, cueStem(stem, stems))
  cue = { ...addState(cue, { id: 'always', name: 'Always', mix: { ...mixOf('always'), ...elsewhere(stems), ...silenced(stems) } }), initial: 'always' }
  for (const area of areaList(areas)) {
    cue = addState(cue, { id: areaId(area), name: `Area ${area}`, mix: { ...mixOf(area), ...silentIn(area, stems) } })
    cue = addRule(cue, { on: 'enter', off: 'leave', target: area, state: areaId(area), quantize, fade })
  }
  return cue
}

/** The sounds that tones on the bench were cut from, by id. */
export const usedSources = ({ stems }: Pick<Bench, 'stems'>): string[] =>
  [...new Set(stems.flatMap(({ pattern }) => pattern?.instrument?.tone?.cut?.source ?? []))]

/**
 * The bench as it is saved. `endings` has what comes after the name of a loop that was made here, such as ".ogg", by its id, and
 * `sources` the file names of what tones were cut from.
 */
export function benchProject(bench: Bench, endings: ReadonlyMap<string, string> = new Map(), sources: ReadonlyMap<string, string> = new Map()): Project {
  const files: string[] = []
  // An arrangement is in the cue. It has no sound of its own.
  // Stems that share their audio have one between them.
  const first = bench.stems.filter((stem, i, all) => !stem.arrangement && all.findIndex((one) => assetOf(one) === assetOf(stem)) === i)
  const assets = first.map((stem) => {
    const { pattern } = stem
    const id = assetOf(stem)
    // A file keeps its own name, whatever the stem is called.
    const file = uniqueFileName(isMade(stem) ? stemLabel(stem) + (endings.get(id) ?? '') : stemSource(stem), files)
    files.push(file)
    return { id, file, ...(pattern ? { pattern } : {}) }
  })
  const cue = { ...benchCue(bench), id: uniqueId(bench.name, []), name: bench.name }
  const names: string[] = []
  const kept = usedSources(bench).map((id) => {
    const file = uniqueFileName(sources.get(id) ?? id, names)
    names.push(file)
    return { id, file }
  })
  return { assets, cues: [cue], ...(kept.length > 0 ? { sources: kept } : {}), ...(bench.credits.trim() ? { credits: bench.credits } : {}) }
}

/** The bench a project was saved from. `durations` has the length of each asset. Throws when it holds more than a bench can show. */
export function projectBench(project: Project, durations: ReadonlyMap<string, number>): Bench {
  const [cue] = project.cues
  if (!cue || project.cues.length > 1) throw new Error('The studio opens only projects with one piece of music')
  const { name, bpm, beatsPerBar, bars } = cue
  const mode: Mode = cue.sections?.length ? 'loops' : 'layers'
  const areas = cue.states.filter((state) => /^area-\d+$/.test(state.id)).length
  const placeOf = ({ id, section, arrangement }: Stem): Plays => {
    const state = cue.states.find(({ mix }) => Object.hasOwn(mix, id))
    const silent = cue.states.find(({ mix }) => mix[id] === 0)
    const away = areaList(areas).find((area) => areaId(area) === silent?.id)
    if (silent) return away ? `not-${away}` : 'never'
    const place = mode === 'loops' ? section : state?.id
    return place === 'always' ? place : (areaList(areas).find((area) => areaId(area) === place) ?? (arrangement ? 'never' : 'arrangement'))
  }
  const stems = cue.stems.map((stem): BenchStem => {
    const { id, assetId, from, name, volume, echo = DEFAULT_ECHO, reverb = DEFAULT_REVERB, lowCut, highCut, bars, arrangement: live } = stem
    const arrangement = live && { ...live, tracks: live.tracks.map(({ stem, volume, bars }) => ({ stem, volume, bars })) }
    const { pattern, file } = project.assets.find((asset) => asset.id === assetId) ?? {}
    return { id, name, volume, duration: arrangement ? patternSeconds(arrangement, cue) : from !== undefined && bars ? patternSeconds({ bars }, cue) : (durations.get(assetId ?? id) ?? 0), plays: placeOf(stem), echo, reverb, ...filtersOf({ lowCut, highCut }), ...(pattern ? { pattern } : arrangement ? { arrangement } : { file, ...(assetId === undefined || assetId === id ? {} : { asset: assetId }), ...(from === undefined ? {} : { from }), ...(bars === undefined ? {} : { bars }) }) }
  })
  const { quantize = 'bar', fade = MODE_FADE[mode] } = cue.rules[0] ?? {}
  const bench: Bench = {
    name, credits: project.credits ?? '', mode, bpm, beatsPerBar, bars, quantize, fade, areas, stems,
  }
  // Whatever got lost on the way would be lost for good at the next save.
  const inOrder = (one: Project) => {
    const [only] = parseProject(serializeProject(one)).cues
    const { stems = [], ...rest } = only ?? {}
    // What is left out is the same as the default written out.
    const all = stems.map(({ echo, reverb, lowCut, highCut, ...stem }) => ({ ...stem, sent: echo?.amount ? echo : null, wet: reverb?.amount ? reverb : null, cuts: filtersOf({ lowCut, highCut }) })).sort((a, b) => (a.id < b.id ? -1 : 1))
    return JSON.stringify({ ...rest, id: '', stems: all })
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
