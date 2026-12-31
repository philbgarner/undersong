// Making a composition: editing its bars, and mixing it down to one loop for a file. The engine plays it without that.
import { activeFilters, echo, echoRepeats, filter, FILTER_MEMORY, reverb, type Filters, type Stereo } from '../effects/effects.ts'
import { barSeconds, beatSeconds, fitLength } from '../engine/clock.ts'
import { BAR_FADE, COMPOSITION_BARS_MAX } from '../model/composition.ts'
import type { Composition, Echo, Grid, Reverb, Track } from '../model/types.ts'

/** An effect is worked out from this much before the loop, next to how long it rings. */
const SETTLE = 1.25

export const createComposition = (bars: number): Composition => ({
  bars: Math.max(1, Math.min(COMPOSITION_BARS_MAX, Math.round(bars))), tracks: [],
})

export const isHeard = ({ tracks }: Composition, stem: string, bar: number) =>
  tracks.some((track) => track.stem === stem && track.bars.includes(bar))

/** The stems that are heard somewhere in it. */
export const usedStems = ({ tracks }: Composition) => tracks.filter(({ bars }) => bars.length > 0).map(({ stem }) => stem)

/** Lets a stem be heard, or not, from one bar up to and with another. A stem that is new to it gets `volume`. */
export function setHeard(
  composition: Composition, { stem, volume }: Pick<Track, 'stem' | 'volume'>, from: number, to: number, heard: boolean,
): Composition {
  const [first, last] = [Math.max(0, Math.min(from, to)), Math.min(composition.bars - 1, Math.max(from, to))]
  const known = composition.tracks.find((track) => track.stem === stem)
  if (!known && !heard) return composition
  const bars = new Set(known?.bars)
  for (let bar = first; bar <= last; bar++) {
    if (heard) bars.add(bar)
    else bars.delete(bar)
  }
  if (known && bars.size === known.bars.length && known.bars.every((bar) => bars.has(bar))) return composition
  const track: Track = { stem, volume, ...known, bars: [...bars].sort((a, b) => a - b) }
  return { ...composition, tracks: known ? composition.tracks.map((one) => (one === known ? track : one)) : [...composition.tracks, track] }
}

export function setTrackVolume(composition: Composition, stem: string, volume: number): Composition {
  const { tracks } = composition
  if (!tracks.some((track) => track.stem === stem)) return { ...composition, tracks: [...tracks, { stem, volume, bars: [] }] }
  return { ...composition, tracks: tracks.map((track) => (track.stem === stem ? { ...track, volume } : track)) }
}

/** Longer: the bars there are repeat. Shorter: the last ones go. */
export function setCompositionBars(composition: Composition, bars: number): Composition {
  const all = Array.from({ length: bars }, (_, bar) => bar)
  const tracks = composition.tracks.map((track) => ({ ...track, bars: all.filter((bar) => track.bars.includes(bar % composition.bars)) }))
  return { ...composition, bars, tracks }
}

/** For a stem that is no longer there. */
export const removeTrack = (composition: Composition, stem: string): Composition =>
  composition.tracks.some((track) => track.stem === stem)
    ? { ...composition, tracks: composition.tracks.filter((track) => track.stem !== stem) }
    : composition

/** A sound that a composition plays, at the sample rate of the mix. */
export interface Ingredient extends Filters {
  /** One or two. */
  channels: readonly Float32Array[]
  /** How much of it goes into the echo and the reverb, from 0 to 1. */
  echo: number
  reverb: number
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
export function loopReverb(middle: Float32Array, sampleRate: number, seconds: number): Stereo {
  const [left, right] = settled(middle, seconds * sampleRate, (input) => reverb(input, sampleRate, seconds))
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

/**
 * The loop of a composition, in two channels, as long as its bars up to the next whole sample. What echoes past its end is at its
 * start, so it repeats without a seam. A mix that would be too loud is turned down as a whole, which leaves its sound alone.
 */
export function mixComposition(
  { bars, tracks }: Composition, grid: Grid, sampleRate: number, ingredients: ReadonlyMap<string, Ingredient>,
  effects: { echo: Echo; reverb: Reverb },
): Stereo {
  const bar = barSeconds(grid) * sampleRate
  const frames = Math.ceil(bars * bar - 1e-3)
  const silence = () => new Float32Array(frames)
  const mix: Stereo = [silence(), silence()]
  let toEcho: Stereo | null = null
  let toReverb: Float32Array | null = null
  const fade = Math.min(bar / 2, BAR_FADE * sampleRate)

  for (const { stem, volume, bars: heard } of tracks) {
    const ingredient = ingredients.get(stem)
    if (heard.length === 0 || volume === 0) continue
    if (!ingredient) throw new Error(`The sound of "${stem}" is missing`)
    const channels = ingredient.channels.map((side) => loopFiltered(side, sampleRate, ingredient))
    const length = channels[0]?.length ?? 0
    const own = fitLength(grid, length / sampleRate).bars
    const round = Math.round(own * bar)
    const isOn = new Set(heard)
    const sides = [0, 1].map((side) => {
      const source = (channels[side] ?? channels[0]) as Float32Array
      const read = (at: number) => {
        const i = at < 0 ? at + round : at >= round ? at - round : at
        // One sample less comes from rounding, not from a gap in the music.
        return source[i] ?? (i === length ? (source[0] ?? 0) : 0)
      }
      const out = silence()
      for (let b = 0; b < bars; b++) {
        const next = (b + 1) % bars
        const [now, then] = [isOn.has(b), isOn.has(next)]
        if (!now && !then) continue
        const from = Math.round(b * bar)
        const to = b === bars - 1 ? frames : Math.round((b + 1) * bar)
        const here = Math.round((b % own) * bar)
        const there = Math.round((next % own) * bar)
        for (let i = from; i < to; i++) {
          // Just before the line this bar fades into the next one. Where the sound simply goes on, both are the same.
          const share = Math.max(0, 1 - (to - i) / fade)
          const old = now ? read(here + i - from) * (1 - share) : 0
          out[i] = (old + (then && share > 0 ? read(there - (to - i)) * share : 0)) * volume
        }
      }
      return out
    })
    const [left, right] = sides as [Float32Array, Float32Array]
    addTo(mix[0], left)
    addTo(mix[1], right)
    if (ingredient.echo > 0) {
      toEcho ??= [silence(), silence()]
      addTo(toEcho[0], left, ingredient.echo)
      addTo(toEcho[1], right, ingredient.echo)
    }
    if (ingredient.reverb > 0) {
      toReverb ??= silence()
      addTo(toReverb, left, ingredient.reverb / 2)
      addTo(toReverb, right, ingredient.reverb / 2)
    }
  }

  if (toEcho) {
    const { beats, repeat } = effects.echo
    toEcho.forEach((side, s) => addTo(mix[s] as Float32Array, loopEcho(side, sampleRate, beats * beatSeconds(grid), repeat)))
  }
  if (toReverb) loopReverb(toReverb, sampleRate, effects.reverb.seconds).forEach((side, s) => addTo(mix[s] as Float32Array, side))
  const peak = mix.reduce((most, side) => side.reduce((loudest, value) => Math.max(loudest, Math.abs(value)), most), 0)
  if (peak > 1) for (const side of mix) for (let i = 0; i < frames; i++) side[i] = (side[i] as number) / peak
  return mix
}
