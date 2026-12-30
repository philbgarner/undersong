// The bench is simpler than a cue: every stem plays always, never, or while the player is in one area. An area either
// adds its stems to the others, or its stems take the place of what played.
import { addRule, addSection, addState, addStem, createCue, fitLength, type Cue, type Quantize } from '../../src/index.ts'

export const AREAS = ['1', '2', '3', '4'] as const
export type Area = (typeof AREAS)[number]
export type Plays = 'always' | 'never' | Area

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
  mode: Mode
  bpm: number
  beatsPerBar: number
  bars: number
  quantize: Quantize
  /** In seconds. */
  fade: number
  stems: readonly BenchStem[]
}

/** Layers come and go gently. A loop has to be there at its first beat. */
export const MODE_FADE: Readonly<Record<Mode, number>> = { layers: 0.5, loops: 0.02 }

export const EMPTY_BENCH: Bench = {
  mode: 'layers', bpm: 120, beatsPerBar: 4, bars: 4, quantize: 'bar', fade: MODE_FADE.layers, stems: [],
}

/** The first stem always plays, and every next one gets the next area, until they run out. */
export const defaultPlays = (index: number): Plays => (index === 0 ? 'always' : (AREAS[index - 1] ?? 'never'))

const areaId = (area: Area) => `area-${area}`

export function benchCue(bench: Bench): Cue {
  return bench.mode === 'loops' ? loopsCue(bench) : layersCue(bench)
}

/** Every place is a section, with the stems that play there. An area without stems changes nothing. */
function loopsCue({ stems, quantize, fade, bpm, beatsPerBar, bars }: Bench): Cue {
  let cue = createCue({ id: 'bench', name: 'Bench', bpm, beatsPerBar, bars })
  for (const plays of ['always', ...AREAS] as const) {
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

function layersCue({ stems, quantize, fade, bpm, beatsPerBar, bars }: Bench): Cue {
  const mixOf = (plays: Plays) => Object.fromEntries(stems.filter((stem) => stem.plays === plays).map(({ id }) => [id, 1]))
  let cue = createCue({ id: 'bench', name: 'Bench', bpm, beatsPerBar, bars })
  for (const { id, name, volume } of stems) cue = addStem(cue, { id, name, volume, assetId: id })
  cue = { ...addState(cue, { id: 'always', name: 'Always', mix: mixOf('always') }), initial: 'always' }
  for (const area of AREAS) {
    cue = addState(cue, { id: areaId(area), name: `Area ${area}`, mix: mixOf(area) })
    cue = addRule(cue, { on: 'enter', off: 'leave', target: area, state: areaId(area), quantize, fade })
  }
  return cue
}

const AUDIO_NAME = /\.(ogg|oga|opus|mp3|wav|flac|m4a|aac|webm)$/i

export function audioFiles(files: Iterable<File>): File[] {
  return [...files]
    .filter((file) => file.type.startsWith('audio/') || AUDIO_NAME.test(file.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}
