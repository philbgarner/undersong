// Filters, echo and reverb as plain calculations. The engine builds the same filters and echo from audio nodes and plays reverbImpulse, and
// the synth runs these over its samples, so both sound alike.
import type { Echo, Reverb, Stem } from '../model/types.ts'
import { ECHO_BEATS, ECHO_REPEAT_MAX, ECHO_SECONDS, FILTER_HERTZ, REVERB_HERTZ, REVERB_SECONDS, REVERB_SIZE } from '../model/limits.ts'

/** What an effect is set to when a sound has none. */
export const DEFAULT_ECHO: Echo = { amount: 0, beats: 0.75, repeat: 0.4 }
export const DEFAULT_REVERB: Reverb = { amount: 0, seconds: 2, size: 1, highCut: 4500 }

/** A reverb without how much goes into it. Sounds in the same room can share one. */
export type Room = Omit<Reverb, 'amount'>

/** Places to begin with. */
export const ROOMS: readonly { id: string; name: string; room: Room }[] = [
  { id: 'small', name: 'Small room', room: { seconds: 0.5, size: 0.4, highCut: 3000 } },
  { id: 'corridor', name: 'Corridor', room: { seconds: 1.3, size: 0.6, highCut: 12_000 } },
  { id: 'room', name: 'Large room', room: { seconds: 2, size: 1, highCut: 4500 } },
  { id: 'hall', name: 'Hall', room: { seconds: 3.2, size: 1.9, highCut: 2600 } },
  { id: 'cave', name: 'Cave', room: { seconds: 5.5, size: 2.5, highCut: 900 } },
]

const isGood = (value: number, { min, max }: { min: number; max: number }) => value >= min && value <= max
const SHARE = { min: 0, max: 1 }

/** What is wrong with the effects of `what`, in words. */
export function effectProblems({ echo, reverb }: { echo?: Echo | undefined; reverb?: Reverb | undefined }, what: string): string[] {
  const checks: [ok: boolean, problem: string][] = []
  if (echo) {
    checks.push(
      [isGood(echo.amount, SHARE), `The echo of ${what} must be from 0 to 1`],
      [isGood(echo.beats, ECHO_BEATS), `The echo of ${what} must take from ${ECHO_BEATS.min} to ${ECHO_BEATS.max} beats`],
      [echo.seconds === undefined || isGood(echo.seconds, ECHO_SECONDS), `The echo of ${what} must take from ${ECHO_SECONDS.min} to ${ECHO_SECONDS.max} seconds`],
      [isGood(echo.repeat, { min: 0, max: ECHO_REPEAT_MAX }), `The repeat of the echo of ${what} must be from 0 to ${ECHO_REPEAT_MAX}`],
    )
  }
  if (reverb) {
    checks.push(
      [isGood(reverb.amount, SHARE), `The reverb of ${what} must be from 0 to 1`],
      [isGood(reverb.seconds, REVERB_SECONDS), `The reverb of ${what} must take from ${REVERB_SECONDS.min} to ${REVERB_SECONDS.max} seconds`],
      [isGood(reverb.size, REVERB_SIZE), `The room size of ${what} must be from ${REVERB_SIZE.min} to ${REVERB_SIZE.max}`],
      [isGood(reverb.highCut, REVERB_HERTZ), `The brightness of the reverb of ${what} must be from ${REVERB_HERTZ.min} to ${REVERB_HERTZ.max} Hz`],
    )
  }
  return checks.flatMap(([ok, problem]) => (ok ? [] : [problem]))
}

/** Two channels of the same length. */
export type Stereo = readonly [left: Float32Array, right: Float32Array]

/** Every repeat is duller than the one before, as if it came off a wall. This is where that begins, in Hz. */
const ECHO_TONE = 5000

/** How much of its last value a one-pole low-pass keeps. */
export const echoDamping = (sampleRate: number) => Math.exp((-2 * Math.PI * ECHO_TONE) / sampleRate)

/** From one repeat to the next, where a beat takes `beat` seconds. */
export const echoSeconds = ({ beats, seconds }: Pick<Echo, 'beats' | 'seconds'>, beat: number) => seconds ?? beats * beat

/** The same for echoes that can share one, whatever goes into each. */
export const echoKey = ({ beats, seconds, repeat }: Echo) => `echo/${seconds === undefined ? beats : `${seconds}s`}/${repeat}`
export const roomKey = ({ seconds, size, highCut }: Room) => `reverb/${seconds}/${size}/${highCut}`

/** How many repeats there are until they are 50 dB below the first. */
export const echoRepeats = (repeat: number) => (repeat > 0 ? 1 + Math.ceil(Math.log(0.00316) / Math.log(repeat)) : 1)

/** Only the echoes, without the sound itself. As long as the input. */
export function echo(input: Float32Array, sampleRate: number, seconds: number, repeat: number): Float32Array {
  const delay = Math.max(1, Math.round(seconds * sampleRate))
  const keep = echoDamping(sampleRate)
  const out = new Float32Array(input.length)
  let dull = 0
  for (let i = delay; i < out.length; i++) {
    dull = (1 - keep) * (out[i - delay] as number) + keep * dull
    out[i] = (input[i - delay] as number) + repeat * dull
  }
  return out
}

// A Schroeder reverb: combs side by side, whose lengths share no beat, then all-passes that blur them. Lengths in seconds.
const COMBS = [0.02531, 0.02694, 0.02896, 0.03075, 0.03224, 0.03381, 0.03531, 0.03667]
const ALL_PASSES = [0.0126, 0.01, 0.00773, 0.0051]
/** The right side has slightly longer ones, which makes it wide. */
const SPREAD = 0.00052
const PRE_DELAY = 0.012
/** How much of the high end a wall gives back. Less, and the sound would close while it dies away. All of it rings like metal. */
const WALL = 0.95

function reverbSide(input: Float32Array, sampleRate: number, { seconds, size }: Room, spread: number): Float32Array {
  const sum = new Float32Array(input.length)
  const pre = Math.round(PRE_DELAY * size * sampleRate)
  for (const length of COMBS) {
    const line = new Float32Array(Math.round((length * size + spread) * sampleRate))
    // 60 dB less after `seconds`.
    const back = 10 ** ((-3 * line.length) / sampleRate / seconds)
    let at = 0
    let dull = 0
    for (let i = pre; i < sum.length; i++) {
      const out = line[at] as number
      dull = out * WALL + dull * (1 - WALL)
      line[at] = (input[i - pre] as number) + dull * back
      if (++at === line.length) at = 0
      sum[i] = (sum[i] as number) + out
    }
  }
  for (const length of ALL_PASSES) {
    const line = new Float32Array(Math.round((length * size + spread) * sampleRate))
    let at = 0
    for (let i = 0; i < sum.length; i++) {
      const held = line[at] as number
      const value = sum[i] as number
      line[at] = value + held * 0.5
      if (++at === line.length) at = 0
      sum[i] = held - value
    }
  }
  return sum
}

const both = (input: Float32Array, sampleRate: number, room: Room): Stereo => [
  reverbSide(input, sampleRate, room, 0),
  reverbSide(input, sampleRate, room, SPREAD),
]

function scale(sound: Stereo, factor: number): Stereo {
  for (const side of sound) for (let i = 0; i < side.length; i++) side[i] = (side[i] as number) * factor
  return sound
}

/** The factor that makes the reverb as loud as what goes in, however long it is. */
function level(impulse: Stereo): number {
  let energy = 0
  for (const side of impulse) for (const value of side) energy += value * value
  return energy > 0 ? Math.sqrt(2 / energy) : 0
}

function clickResponse(sampleRate: number, room: Room): Stereo {
  const click = new Float32Array(Math.ceil((room.seconds + PRE_DELAY * room.size + 0.1) * sampleRate))
  click[0] = 1
  return both(click, sampleRate, room)
}

/** What a single click sounds like in the room, to convolve with. */
export function reverbImpulse(sampleRate: number, room: Room): Stereo {
  const impulse = clickResponse(sampleRate, room)
  return darkened(scale(impulse, level(impulse)), sampleRate, room)
}

/** After its level is set, so that a darker room isn't louder. */
const darkened = ([left, right]: Stereo, sampleRate: number, { highCut }: Room): Stereo =>
  highCut < REVERB_HERTZ.max ? [filter(left, sampleRate, 'highCut', highCut), filter(right, sampleRate, 'highCut', highCut)] : [left, right]

/** The level of the last room asked for: it is the same for every sound in it. */
let lastLevel = { room: '', value: 0 }

function roomLevel(sampleRate: number, room: Room): number {
  const key = `${sampleRate}/${room.seconds}/${room.size}`
  if (lastLevel.room !== key) lastLevel = { room: key, value: level(clickResponse(sampleRate, room)) }
  return lastLevel.value
}

/** Only the reverb, without the sound itself. As long as the input, which is one channel. */
export function reverb(input: Float32Array, sampleRate: number, room: Room): Stereo {
  return darkened(scale(both(input, sampleRate, room), roomLevel(sampleRate, room)), sampleRate, room)
}

export type FilterKind = 'lowCut' | 'highCut'
export type Filters = Pick<Stem, FilterKind>

/** The filters that take something away, with their frequency. */
export function activeFilters({ lowCut = FILTER_HERTZ.min, highCut = FILTER_HERTZ.max }: Filters): [FilterKind, number][] {
  return [
    ...(lowCut > FILTER_HERTZ.min ? [['lowCut', lowCut] as [FilterKind, number]] : []),
    ...(highCut < FILTER_HERTZ.max ? [['highCut', highCut] as [FilterKind, number]] : []),
  ]
}

/** No bump at the frequency itself. In decibels, as browsers want it. */
export const FILTER_Q = 20 * Math.log10(Math.SQRT1_2)
/** How long the lowest filter remembers what came before, in seconds. */
export const FILTER_MEMORY = 0.25

/** 12 dB less for every octave further, as the BiquadFilterNode of a browser does it. As long as the input. */
export function filter(input: Float32Array, sampleRate: number, kind: FilterKind, hertz: number): Float32Array {
  const angle = 2 * Math.PI * Math.min(0.499, hertz / sampleRate)
  const cos = Math.cos(angle)
  const alpha = Math.sin(angle) * Math.SQRT1_2
  const side = (kind === 'highCut' ? 1 - cos : 1 + cos) / 2 / (1 + alpha)
  const middle = kind === 'highCut' ? 2 * side : -2 * side
  const [back1, back2] = [(-2 * cos) / (1 + alpha), (1 - alpha) / (1 + alpha)]
  const out = new Float32Array(input.length)
  let [in1, in2, out1, out2] = [0, 0, 0, 0]
  for (let i = 0; i < input.length; i++) {
    const value = input[i] as number
    const next = side * value + middle * in1 + side * in2 - back1 * out1 - back2 * out2
    ;[in2, in1, out2, out1] = [in1, value, out1, next]
    out[i] = next
  }
  return out
}
