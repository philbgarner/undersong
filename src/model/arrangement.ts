// An arrangement is a stem that plays other stems, each in its own bars. It is played live: every track is a voice of its
// own, so it can also wait for a state, such as that of an area. What is worked out here, the engine plays.
import { FILTER_HERTZ } from './limits.ts'
import { activeStates, direct, NO_DIRECTION, resolveMix, resolveSection, type Direction } from './director.ts'
import type { Arrangement, Cue, Echo, Reverb, Rule, Stem } from './types.ts'

export const ARRANGEMENT_BARS_MAX = 64
/** Where a track comes in or goes, it fades just before the bar line, so that the first beat keeps its attack. In seconds. */
export const BAR_FADE = 0.005

/** What is wrong with an arrangement, in words. `stems` are those it may play. Empty when it can be played. */
export function validateArrangement({ bars, tracks }: Arrangement, stems: ReadonlySet<string>): string[] {
  const problems: string[] = []
  const isBars = Number.isInteger(bars) && bars >= 1 && bars <= ARRANGEMENT_BARS_MAX
  if (!isBars) problems.push(`An arrangement must have from 1 to ${ARRANGEMENT_BARS_MAX} bars`)
  const seen = new Set<string>()
  for (const { stem, volume, bars: heard } of tracks) {
    if (!stems.has(stem)) problems.push(`An arrangement can't play "${stem}"`)
    if (seen.has(stem)) problems.push(`An arrangement has "${stem}" twice`)
    seen.add(stem)
    if (!(Number.isFinite(volume) && volume >= 0)) problems.push(`The volume of "${stem}" must be 0 or more`)
    if (!heard.every((bar, i) => Number.isInteger(bar) && bar >= 0 && bar < bars && (i === 0 || bar > (heard[i - 1] as number)))) {
      problems.push(`The bars of "${stem}" are out of range`)
    }
  }
  return problems
}

/** One sound as it is played: a stem by itself, or a track of an arrangement. */
export interface PlayedStem extends Omit<Stem, 'echo' | 'reverb'> {
  assetId: string
  /** A track can go into two of each: its stem's own, and that of the arrangement. */
  echoes: readonly Echo[]
  reverbs: readonly Reverb[]
  track?: {
    /** The arrangement it belongs to. */
    arrangement: string
    /** The stem it plays. */
    stem: string
    /** The bars it is heard in, out of `of`. */
    bars: readonly number[]
    of: number
    /** It is heard only while one of these is active. */
    states?: readonly string[]
    /** It is silent while one of these is. */
    except?: readonly string[]
  }
}

/** A cut of the arrangement works on its tracks too. The stronger one counts. */
function cutsOf(track: Stem, arrangement: Stem): Pick<Stem, 'lowCut' | 'highCut'> {
  const lowCut = Math.max(track.lowCut ?? FILTER_HERTZ.min, arrangement.lowCut ?? FILTER_HERTZ.min)
  const highCut = Math.min(track.highCut ?? FILTER_HERTZ.max, arrangement.highCut ?? FILTER_HERTZ.max)
  return { lowCut, highCut }
}

/** The effects of several that work on one sound. Where they are set alike, they are one. */
function together<T extends Echo | Reverb>(all: readonly (T | undefined)[]): T[] {
  const kinds = new Map<string, T>()
  for (const one of all) {
    if (!one || one.amount === 0) continue
    const key = JSON.stringify(Object.entries({ ...one, amount: 0 }).sort())
    kinds.set(key, { ...one, amount: Math.min(1, (kinds.get(key)?.amount ?? 0) + one.amount) })
  }
  return [...kinds.values()]
}

/** Every sound of a cue. A track is as loud as it and its arrangement say; the stem's own volume is only for when it plays by itself. */
export function playedStems({ stems }: Cue): PlayedStem[] {
  return stems.flatMap((stem): PlayedStem[] => {
    const { arrangement, assetId, echo, reverb, ...rest } = stem
    if (!arrangement) return assetId === undefined ? [] : [{ ...rest, assetId, echoes: together([echo]), reverbs: together([reverb]) }]
    return arrangement.tracks.flatMap(({ stem: id, volume, bars, states, except }) => {
      const source = stems.find((one) => one.id === id)
      if (source?.assetId === undefined || bars.length === 0) return []
      return [{
        ...rest,
        id: `${stem.id}\n${id}`,
        assetId: source.assetId,
        ...(source.bars === undefined ? {} : { bars: source.bars }),
        ...(source.from === undefined ? {} : { from: source.from }),
        volume: stem.volume * volume,
        ...cutsOf(source, stem),
        echoes: together([source.echo, echo]),
        reverbs: together([source.reverb, reverb]),
        track: { arrangement: stem.id, stem: id, bars, of: arrangement.bars, ...(states ? { states } : {}), ...(except ? { except } : {}) },
      }]
    })
  })
}

/** The arrangements that have a stem in them somewhere. */
export const arrangementsOf = ({ stems }: Pick<Cue, 'stems'>, id: string): Stem[] =>
  stems.filter(({ arrangement }) => arrangement?.tracks.some(({ stem, bars }) => stem === id && bars.length > 0))

/**
 * The volume every played stem should have, by its id. While an arrangement plays, the stems in it are heard only as a part of
 * it, never by themselves as well.
 */
export function resolvePlayed(cue: Cue, played: readonly PlayedStem[], direction: Direction): Map<string, number> {
  const mix = resolveMix(cue, direction)
  const section = resolveSection(cue, direction)
  const active = new Set(activeStates(cue, direction).map(({ id }) => id))
  return new Map(played.map((one) => {
    const { id, track } = one
    if (track) {
      const isOn = (state: string) => active.has(state)
      const isHeard = (track.states?.some(isOn) ?? true) && !track.except?.some(isOn)
      return [id, isHeard ? (mix.get(track.arrangement) ?? 0) : 0]
    }
    const isTaken = arrangementsOf(cue, id).some((arrangement) => {
      if ((mix.get(arrangement.id) ?? 0) === 0) return false
      // Two of the same section are only ever heard together, two of different ones never.
      return arrangement.section === undefined || arrangement.section === one.section || (one.section === undefined && arrangement.section === section)
    })
    return [id, isTaken ? 0 : (mix.get(id) ?? 0)]
  }))
}

/** A sound that is heard, for an editor to show or measure. */
export interface HeardSound {
  /** The stem it is, also when an arrangement plays it. */
  stem: string
  assetId: string
  /** With the stem's own volume, or that of the arrangement and its track. */
  volume: number
  /** In an arrangement: the bars it is heard in, out of `of`. */
  bars?: readonly number[]
  of?: number
}

/** What is heard after these events, each with its id, once every fade is over. */
export function heardSounds(cue: Cue, events: readonly (readonly [event: string, id?: string])[] = []): HeardSound[] {
  const direction = events.reduce((before, [event, id]) => direct(cue, before, event, id).direction, NO_DIRECTION)
  const played = playedStems(cue)
  const volumes = resolvePlayed(cue, played, direction)
  const section = resolveSection(cue, direction)
  return played.flatMap((one) => {
    const volume = one.volume * (volumes.get(one.id) ?? 0)
    if (volume === 0 || (one.section !== undefined && one.section !== section)) return []
    const { track, assetId } = one
    return [{ stem: track?.stem ?? one.id, assetId, volume, ...(track ? { bars: track.bars, of: track.of } : {}) }]
  })
}

/** Whether a rule decides about a played stem, and not only about others. */
export function concerns(cue: Cue, rule: Rule, { id, track }: PlayedStem): boolean {
  const mix = cue.states.find((state) => state.id === rule.state)?.mix ?? {}
  if (track) return Object.hasOwn(mix, track.arrangement) || [...(track.states ?? []), ...(track.except ?? [])].includes(rule.state)
  return Object.hasOwn(mix, id) || arrangementsOf(cue, id).some((arrangement) => Object.hasOwn(mix, arrangement.id))
}

/**
 * The bars in which the end of a loop can still ring on. The loop of `own` bars is heard in the bars `heard` out of `of`, after
 * which everything starts anew. It rings on into its next round only if its last bar was heard, just before.
 */
export function ringBars(heard: readonly number[], of: number, own: number): number[] {
  const on = new Set(heard)
  return Array.from({ length: of }, (_, bar) => bar).filter((bar) => {
    const start = Math.floor(bar / own) * own
    // A loop that doesn't fit is cut off at the end, before its own.
    return start > 0 ? on.has(start - 1) : of % own === 0 && on.has(of - 1)
  })
}

/**
 * The volume of a track over its bars, as samples at `rate`. `from` and `seconds` say which part of the arrangement, which
 * repeats: its end leads into its own start.
 */
export function barGate(
  { bars, of }: { bars: readonly number[]; of: number }, barSeconds: number, rate: number, from = 0, seconds = of * barSeconds,
): Float32Array<ArrayBuffer> {
  const on = new Set(bars)
  const levelIn = (bar: number) => (on.has(bar % of) ? 1 : 0)
  const barAt = (time: number) => Math.floor(time / barSeconds + 1e-6)
  const fade = Math.min(BAR_FADE, barSeconds / 2, seconds / 2)
  const levels = new Float32Array(Math.ceil(seconds * rate - 1e-3))
  // Bar by bar, as this can be minutes long and has to be there at once.
  for (let bar = barAt(from), i = 0; i < levels.length; bar++) {
    const line = (bar + 1) * barSeconds
    const isLast = line >= from + seconds - 1e-6
    const next = isLast ? from + seconds : line
    const end = isLast ? levels.length : Math.min(levels.length, Math.max(i, Math.ceil((line - 1e-6 * barSeconds - from) * rate)))
    const [level, after] = [levelIn(bar), levelIn(isLast ? barAt(from) : bar + 1)]
    levels.fill(level, i, end)
    for (let n = Math.max(i, Math.floor((next - fade - from) * rate)); n < end; n++) {
      const share = Math.max(0, 1 - (next - from - n / rate) / fade)
      levels[n] = level * (1 - share) + after * share
    }
    i = end
  }
  return levels
}
