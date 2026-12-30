// The bench is simpler than a cue: every stem plays always, never, or while the player is in one area.
import { addRule, addState, addStem, createCue, type Cue, type Quantize } from '../../src/index.ts'

export const AREAS = ['1', '2', '3', '4'] as const
export type Area = (typeof AREAS)[number]
export type Plays = 'always' | 'never' | Area

export interface BenchStem {
  /** Also the id of its audio. */
  id: string
  name: string
  volume: number
  plays: Plays
}

export interface Bench {
  bpm: number
  beatsPerBar: number
  bars: number
  quantize: Quantize
  /** In seconds. */
  fade: number
  stems: readonly BenchStem[]
}

export const EMPTY_BENCH: Bench = { bpm: 120, beatsPerBar: 4, bars: 4, quantize: 'bar', fade: 0.5, stems: [] }

/** The first stem always plays, and every next one gets the next area, until they run out. */
export const defaultPlays = (index: number): Plays => (index === 0 ? 'always' : (AREAS[index - 1] ?? 'never'))

export function benchCue({ stems, quantize, fade, ...grid }: Bench): Cue {
  const mixOf = (plays: Plays) => Object.fromEntries(stems.filter((stem) => stem.plays === plays).map(({ id }) => [id, 1]))
  let cue = createCue({ id: 'bench', name: 'Bench', ...grid })
  for (const { id, name, volume } of stems) cue = addStem(cue, { id, name, volume, assetId: id })
  cue = { ...addState(cue, { id: 'always', name: 'Always', mix: mixOf('always') }), initial: 'always' }
  for (const area of AREAS) {
    cue = addState(cue, { id: `area-${area}`, name: `Area ${area}`, mix: mixOf(area) })
    cue = addRule(cue, { on: 'enter', off: 'leave', target: area, state: `area-${area}`, quantize, fade })
  }
  return cue
}

const AUDIO_NAME = /\.(ogg|oga|opus|mp3|wav|flac|m4a|aac|webm)$/i

export function audioFiles(files: Iterable<File>): File[] {
  return [...files]
    .filter((file) => file.type.startsWith('audio/') || AUDIO_NAME.test(file.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}
