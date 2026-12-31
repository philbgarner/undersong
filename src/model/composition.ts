// A composition is a stem that plays other stems, each in its own bars. It is played live: every track is a voice of its
// own, so it can also wait for a state, such as that of an area. What is worked out here, the engine plays.
import { FILTER_HERTZ } from './limits.ts'
import { activeStates, direct, NO_DIRECTION, resolveMix, resolveSection, type Direction } from './director.ts'
import type { Composition, Cue, Rule, Stem } from './types.ts'

export const COMPOSITION_BARS_MAX = 64
/** Where a track comes in or goes, it fades just before the bar line, so that the first beat keeps its attack. In seconds. */
export const BAR_FADE = 0.005

/** What is wrong with a composition, in words. `stems` are those it may play. Empty when it can be played. */
export function validateComposition({ bars, tracks }: Composition, stems: ReadonlySet<string>): string[] {
  const problems: string[] = []
  const isBars = Number.isInteger(bars) && bars >= 1 && bars <= COMPOSITION_BARS_MAX
  if (!isBars) problems.push(`A composition must have from 1 to ${COMPOSITION_BARS_MAX} bars`)
  const seen = new Set<string>()
  for (const { stem, volume, bars: heard } of tracks) {
    if (!stems.has(stem)) problems.push(`A composition can't play "${stem}"`)
    if (seen.has(stem)) problems.push(`A composition has "${stem}" twice`)
    seen.add(stem)
    if (!(Number.isFinite(volume) && volume >= 0)) problems.push(`The volume of "${stem}" must be 0 or more`)
    if (!heard.every((bar, i) => Number.isInteger(bar) && bar >= 0 && bar < bars && (i === 0 || bar > (heard[i - 1] as number)))) {
      problems.push(`The bars of "${stem}" are out of range`)
    }
  }
  return problems
}

/** One sound as it is played: a stem by itself, or a track of a composition. */
export interface PlayedStem extends Stem {
  assetId: string
  track?: {
    /** The composition it belongs to. */
    composition: string
    /** The stem it plays. */
    stem: string
    /** The bars it is heard in, out of `of`. */
    bars: readonly number[]
    of: number
    /** It is heard only while one of these is active. */
    states?: readonly string[]
  }
}

/** A cut of the composition works on its tracks too. The stronger one counts. */
function cutsOf(track: Stem, composition: Stem): Pick<Stem, 'lowCut' | 'highCut'> {
  const lowCut = Math.max(track.lowCut ?? FILTER_HERTZ.min, composition.lowCut ?? FILTER_HERTZ.min)
  const highCut = Math.min(track.highCut ?? FILTER_HERTZ.max, composition.highCut ?? FILTER_HERTZ.max)
  return { lowCut, highCut }
}

/** Every sound of a cue. A track is as loud as it and its composition say; the stem's own volume is only for when it plays by itself. */
export function playedStems({ stems }: Cue): PlayedStem[] {
  return stems.flatMap((stem): PlayedStem[] => {
    const { composition, assetId, ...rest } = stem
    if (!composition) return assetId === undefined ? [] : [{ ...rest, assetId }]
    return composition.tracks.flatMap(({ stem: id, volume, bars, states }) => {
      const source = stems.find((one) => one.id === id)
      if (source?.assetId === undefined || bars.length === 0) return []
      return [{
        ...rest,
        id: `${stem.id}\n${id}`,
        assetId: source.assetId,
        volume: stem.volume * volume,
        ...cutsOf(source, stem),
        echo: Math.min(1, (stem.echo ?? 0) + (source.echo ?? 0)),
        reverb: Math.min(1, (stem.reverb ?? 0) + (source.reverb ?? 0)),
        track: { composition: stem.id, stem: id, bars, of: composition.bars, ...(states ? { states } : {}) },
      }]
    })
  })
}

/** The compositions that have a stem in them somewhere. */
export const compositionsOf = ({ stems }: Pick<Cue, 'stems'>, id: string): Stem[] =>
  stems.filter(({ composition }) => composition?.tracks.some(({ stem, bars }) => stem === id && bars.length > 0))

/**
 * The volume every played stem should have, by its id. While a composition plays, the stems in it are heard only as a part of
 * it, never by themselves as well.
 */
export function resolvePlayed(cue: Cue, played: readonly PlayedStem[], direction: Direction): Map<string, number> {
  const mix = resolveMix(cue, direction)
  const section = resolveSection(cue, direction)
  const active = new Set(activeStates(cue, direction).map(({ id }) => id))
  return new Map(played.map((one) => {
    const { id, track } = one
    if (track) return [id, !track.states || track.states.some((state) => active.has(state)) ? (mix.get(track.composition) ?? 0) : 0]
    const isTaken = compositionsOf(cue, id).some((composition) => {
      if ((mix.get(composition.id) ?? 0) === 0) return false
      // Two of the same section are only ever heard together, two of different ones never.
      return composition.section === undefined || composition.section === one.section || (one.section === undefined && composition.section === section)
    })
    return [id, isTaken ? 0 : (mix.get(id) ?? 0)]
  }))
}

/** A sound that is heard, for an editor to show or measure. */
export interface HeardSound {
  /** The stem it is, also when a composition plays it. */
  stem: string
  assetId: string
  /** With the stem's own volume, or that of the composition and its track. */
  volume: number
  /** In a composition: the bars it is heard in, out of `of`. */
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
  if (track) return Object.hasOwn(mix, track.composition) || (track.states?.includes(rule.state) ?? false)
  return Object.hasOwn(mix, id) || compositionsOf(cue, id).some((composition) => Object.hasOwn(mix, composition.id))
}

/**
 * The volume of a track over its bars, as samples at `rate`. `from` and `seconds` say which part of the composition, which
 * repeats: its end leads into its own start.
 */
export function barGate(
  { bars, of }: { bars: readonly number[]; of: number }, barSeconds: number, rate: number, from = 0, seconds = of * barSeconds,
): Float32Array<ArrayBuffer> {
  const on = new Set(bars)
  const isOn = (time: number) => on.has(Math.floor(time / barSeconds + 1e-6) % of)
  const fade = Math.min(BAR_FADE, barSeconds / 2, seconds / 2)
  return Float32Array.from({ length: Math.ceil(seconds * rate - 1e-3) }, (_, i) => {
    const time = from + i / rate
    const line = (Math.floor(time / barSeconds + 1e-6) + 1) * barSeconds
    const isLast = line >= from + seconds - 1e-6
    const next = isLast ? from + seconds : line
    const share = Math.max(0, 1 - (next - time) / fade)
    return (isOn(time) ? 1 - share : 0) + (isOn(isLast ? from : line) ? share : 0)
  })
}
