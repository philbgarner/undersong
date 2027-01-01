// Making an arrangement: editing its bars, and mixing it down to one loop for a file. The engine plays it without that.
import { activeFilters, echo, echoRepeats, filter, FILTER_MEMORY, reverb, type Filters, type Room, type Stereo } from '../effects/effects.ts'
import { sliceLoop } from '../effects/slice.ts'
import { tailRing, withoutSilence } from '../effects/tail.ts'
import { barSeconds, beatSeconds, fitLength } from '../engine/clock.ts'
import { ARRANGEMENT_BARS_MAX, BAR_FADE, ringBars } from '../model/arrangement.ts'
import type { Arrangement, Echo, Grid, Reverb, Track } from '../model/types.ts'

/** An effect is worked out from this much before the loop, next to how long it rings. */
const SETTLE = 1.25

export const createArrangement = (bars: number): Arrangement => ({
  bars: Math.max(1, Math.min(ARRANGEMENT_BARS_MAX, Math.round(bars))), tracks: [],
})

export const isHeard = ({ tracks }: Arrangement, stem: string, bar: number) =>
  tracks.some((track) => track.stem === stem && track.bars.includes(bar))

/** The stems that are heard somewhere in it. */
export const usedStems = ({ tracks }: Arrangement) => tracks.filter(({ bars }) => bars.length > 0).map(({ stem }) => stem)

/** Lets a stem be heard, or not, from one bar up to and with another. A stem that is new to it gets `volume`. */
export function setHeard(
  arrangement: Arrangement, { stem, volume }: Pick<Track, 'stem' | 'volume'>, from: number, to: number, heard: boolean,
): Arrangement {
  const [first, last] = [Math.max(0, Math.min(from, to)), Math.min(arrangement.bars - 1, Math.max(from, to))]
  const known = arrangement.tracks.find((track) => track.stem === stem)
  if (!known && !heard) return arrangement
  const bars = new Set(known?.bars)
  for (let bar = first; bar <= last; bar++) {
    if (heard) bars.add(bar)
    else bars.delete(bar)
  }
  if (known && bars.size === known.bars.length && known.bars.every((bar) => bars.has(bar))) return arrangement
  const track: Track = { stem, volume, ...known, bars: [...bars].sort((a, b) => a - b) }
  return { ...arrangement, tracks: known ? arrangement.tracks.map((one) => (one === known ? track : one)) : [...arrangement.tracks, track] }
}

export function setTrackVolume(arrangement: Arrangement, stem: string, volume: number): Arrangement {
  const { tracks } = arrangement
  if (!tracks.some((track) => track.stem === stem)) return { ...arrangement, tracks: [...tracks, { stem, volume, bars: [] }] }
  return { ...arrangement, tracks: tracks.map((track) => (track.stem === stem ? { ...track, volume } : track)) }
}

/** Longer: the bars there are repeat. Shorter: the last ones go. */
export function setArrangementBars(arrangement: Arrangement, bars: number): Arrangement {
  const all = Array.from({ length: bars }, (_, bar) => bar)
  const tracks = arrangement.tracks.map((track) => ({ ...track, bars: all.filter((bar) => track.bars.includes(bar % arrangement.bars)) }))
  return { ...arrangement, bars, tracks }
}

/** For a stem that is no longer there. */
export const removeTrack = (arrangement: Arrangement, stem: string): Arrangement =>
  arrangement.tracks.some((track) => track.stem === stem)
    ? { ...arrangement, tracks: arrangement.tracks.filter((track) => track.stem !== stem) }
    : arrangement

/** A sound that an arrangement plays, at the sample rate of the mix. */
export interface Ingredient extends Filters {
  /** One or two. */
  channels: readonly Float32Array[]
  /** How many bars its loop has, as in a stem. */
  bars?: number
  /** Where that begins in `channels`, in seconds, as in a stem. */
  from?: number
  /** The same as it is the first time around, as renderRounds gives it. Left out: `channels` have their tail after the loop, if any. */
  first?: readonly Float32Array[]
  echo?: Echo
  reverb?: Reverb
}

/** What an effect gives for a loop that has been playing for as long as the effect rings, in `tail` samples. */
export function settled<T extends readonly Float32Array[]>(loop: Float32Array, tail: number, run: (input: Float32Array) => T): Float32Array[] {
  const before = Math.ceil(tail * SETTLE)
  const input = new Float32Array(before + loop.length)
  input.set(loop, before)
  // Everything before it is the same loop, from back to front.
  for (let end = before; end > 0; end -= loop.length) {
    const count = Math.min(end, loop.length)
    input.set(loop.subarray(loop.length - count), end - count)
  }
  return run(input).map((side) => side.slice(before))
}

/** The echo of one side of a loop, without the loop itself. */
export function loopEcho(side: Float32Array, sampleRate: number, seconds: number, repeat: number): Float32Array {
  return settled(side, seconds * echoRepeats(repeat) * sampleRate, (input) => [echo(input, sampleRate, seconds, repeat)])[0] as Float32Array
}

/** The reverb of a loop, without the loop itself. */
export function loopReverb(middle: Float32Array, sampleRate: number, room: Room): Stereo {
  const [left, right] = settled(middle, room.seconds * sampleRate, (input) => reverb(input, sampleRate, room))
  return [left as Float32Array, right as Float32Array]
}

/** A loop through its filters. */
function loopFiltered(side: Float32Array, sampleRate: number, filters: Filters): Float32Array {
  const active = activeFilters(filters)
  if (active.length === 0 || side.length === 0) return side
  const run = (input: Float32Array) => [active.reduce((sound, [kind, hertz]) => filter(sound, sampleRate, kind, hertz), input)]
  return settled(side, FILTER_MEMORY * sampleRate, run)[0] as Float32Array
}

function addTo(target: Float32Array, sound: Float32Array, amount = 1) {
  for (let i = 0; i < target.length; i++) target[i] = (target[i] as number) + (sound[i] as number) * amount
}

/** A sound as it is the first time around, and as it is in every other round. */
function roundsOf({ channels, first, bars, from }: Ingredient, grid: Grid, sampleRate: number): { own: number; loop: readonly Float32Array[]; first?: readonly Float32Array[] } {
  if (from !== undefined && bars !== undefined) return { own: bars, loop: sliceLoop(channels, sampleRate, from, bars * barSeconds(grid)) }
  const { bars: own, seconds, hasTail } = fitLength(grid, (channels[0]?.length ?? 0) / sampleRate, first ? undefined : bars)
  if (first) return { own, loop: channels, first }
  const round = seconds * sampleRate
  const ring = hasTail && tailRing(channels, round)
  if (!ring) return { own, loop: channels }
  const once = channels.map((channel) => channel.slice(0, Math.ceil(round - 1e-3)))
  return { own, loop: once.map((channel, c) => channel.map((value, i) => value + (ring[c]?.[i] ?? 0))), first: once }
}

/**
 * The loop of an arrangement, in two channels, as long as its bars up to the next whole sample. What echoes past its end is at its
 * start, so it repeats without a seam. A mix that would be too loud is turned down as a whole, which leaves its sound alone.
 * With `tail` it is played once, and what rings on comes after its last bar.
 */
export function mixArrangement(
  { bars, tracks }: Arrangement, grid: Grid, sampleRate: number, ingredients: ReadonlyMap<string, Ingredient>, { tail = false }: { tail?: boolean } = {},
): Stereo {
  const bar = barSeconds(grid) * sampleRate
  const frames = Math.ceil(bars * bar - 1e-3)
  const played = tracks.filter(({ bars: heard, volume }) => heard.length > 0 && volume > 0).map(({ stem, volume, bars: heard }) => {
    const ingredient = ingredients.get(stem)
    if (!ingredient) throw new Error(`The sound of "${stem}" is missing`)
    return { volume, heard, ingredient, ...roundsOf(ingredient, grid, sampleRate) }
  })
  // The rounds after the last bar, in which only tails are heard, and then the effects.
  const over = tail ? Math.max(0, ...played.map(({ own }) => own)) : 0
  const wet = tail ? Math.max(0, ...played.map(({ ingredient: { echo: repeats, reverb: room } }) => Math.max(
    repeats?.amount ? repeats.beats * beatSeconds(grid) * echoRepeats(repeats.repeat) : 0, room?.amount ? room.seconds : 0,
  ))) : 0
  const total = tail ? Math.ceil((bars + over) * bar + wet * sampleRate) : frames
  const silence = () => new Float32Array(total)
  const mix: Stereo = [silence(), silence()]
  /** What goes into each effect. Sounds that have it set alike share one. */
  const toEcho = new Map<string, { settings: Echo; sides: Stereo }>()
  const toReverb = new Map<string, { settings: Reverb; middle: Float32Array }>()
  const fade = Math.min(bar / 2, BAR_FADE * sampleRate)

  for (const { volume, heard, ingredient, own, loop, first } of played) {
    const filtered = (sides: readonly Float32Array[]) => sides.map((side) => loopFiltered(side, sampleRate, ingredient))
    const channels = filtered(loop)
    const length = channels[0]?.length ?? 0
    const round = Math.round(own * bar)
    const isOn = new Set(heard)
    // Played once, its end doesn't come before its start.
    const rings = new Set(tail ? ringBars(heard, Math.ceil((bars + own) / bars) * bars, own) : ringBars(heard, bars, own))
    const clean = first && rings.size < (tail ? Infinity : bars) ? filtered(first) : channels
    const sides = [0, 1].map((side) => {
      const read = (at: number, bar: number) => {
        const from = rings.has(bar) ? channels : clean
        const source = (from[side] ?? from[0]) as Float32Array
        const i = at < 0 ? at + round : at >= round ? at - round : at
        // One sample less comes from rounding, not from a gap in the music.
        return source[i] ?? (i === length ? (source[0] ?? 0) : 0)
      }
      const out = silence()
      const goesOn = tail && bars % own === 0 && rings.has(bars)
      for (let b = 0; b < bars; b++) {
        const next = (b + 1) % bars
        const [now, then] = [isOn.has(b), isOn.has(next) && !(tail && next === 0)]
        if (!now && !then) continue
        const from = Math.round(b * bar)
        const to = b === bars - 1 ? frames : Math.round((b + 1) * bar)
        const here = Math.round((b % own) * bar)
        const there = Math.round((next % own) * bar)
        for (let i = from; i < to; i++) {
          // Just before the line this bar fades into the next one. Where the sound simply goes on, both are the same.
          const share = goesOn && b === bars - 1 ? 0 : Math.max(0, 1 - (to - i) / fade)
          const old = now ? read(here + i - from, b) * (1 - share) : 0
          out[i] = (old + (then && share > 0 ? read(there - (to - i), next) * share : 0)) * volume
        }
      }
      // After the last bar only what is added to a round is left.
      for (let b = bars; goesOn && b < bars + own; b++) {
        const [from, here] = [Math.round(b * bar), Math.round((b - bars) * bar)]
        const [ringing, alone] = [channels[side] ?? channels[0], clean[side] ?? clean[0]] as [Float32Array, Float32Array]
        const count = Math.min(Math.round((b + 1) * bar) - from, length - here)
        for (let i = 0; i < count; i++) out[from + i] = ((ringing[here + i] as number) - (alone[here + i] as number)) * volume
      }
      return out
    })
    const [left, right] = sides as [Float32Array, Float32Array]
    addTo(mix[0], left)
    addTo(mix[1], right)
    const { echo: repeats, reverb: room } = ingredient
    if (repeats && repeats.amount > 0) {
      const key = `${repeats.beats}/${repeats.repeat}`
      const bus = toEcho.get(key) ?? { settings: repeats, sides: [silence(), silence()] as const }
      toEcho.set(key, bus)
      addTo(bus.sides[0], left, repeats.amount)
      addTo(bus.sides[1], right, repeats.amount)
    }
    if (room && room.amount > 0) {
      const key = `${room.seconds}/${room.size}/${room.tone}`
      const bus = toReverb.get(key) ?? { settings: room, middle: silence() }
      toReverb.set(key, bus)
      addTo(bus.middle, left, room.amount / 2)
      addTo(bus.middle, right, room.amount / 2)
    }
  }

  for (const { settings: { beats, repeat }, sides } of toEcho.values()) {
    sides.forEach((side, s) => addTo(mix[s] as Float32Array, (tail ? echo : loopEcho)(side, sampleRate, beats * beatSeconds(grid), repeat)))
  }
  for (const { settings, middle } of toReverb.values()) (tail ? reverb : loopReverb)(middle, sampleRate, settings).forEach((side, s) => addTo(mix[s] as Float32Array, side))
  const peak = mix.reduce((most, side) => side.reduce((loudest, value) => Math.max(loudest, Math.abs(value)), most), 0)
  if (peak > 1) for (const side of mix) for (let i = 0; i < side.length; i++) side[i] = (side[i] as number) / peak
  return tail ? withoutSilence(mix, frames) : mix
}
