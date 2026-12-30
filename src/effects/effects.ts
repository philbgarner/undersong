// Echo and reverb as plain calculations. The engine builds the same echo from audio nodes and plays reverbImpulse, and
// the synth runs these over its samples, so both sound alike.
import type { Echo, Reverb } from '../model/types.ts'

export const DEFAULT_ECHO: Echo = { beats: 0.75, repeat: 0.4 }
export const DEFAULT_REVERB: Reverb = { seconds: 2 }

/** Two channels of the same length. */
export type Stereo = readonly [left: Float32Array, right: Float32Array]

/** Every repeat is duller than the one before, as if it came off a wall. This is where that begins, in Hz. */
const ECHO_TONE = 5000

/** How much of its last value a one-pole low-pass keeps. */
export const echoDamping = (sampleRate: number) => Math.exp((-2 * Math.PI * ECHO_TONE) / sampleRate)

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
/** How much of the high end every round loses. */
const DAMPING = 0.3

function reverbSide(input: Float32Array, sampleRate: number, seconds: number, spread: number): Float32Array {
  const sum = new Float32Array(input.length)
  const pre = Math.round(PRE_DELAY * sampleRate)
  for (const length of COMBS) {
    const line = new Float32Array(Math.round((length + spread) * sampleRate))
    // 60 dB less after `seconds`.
    const back = 10 ** ((-3 * line.length) / sampleRate / seconds)
    let at = 0
    let dull = 0
    for (let i = pre; i < sum.length; i++) {
      const out = line[at] as number
      dull = out * (1 - DAMPING) + dull * DAMPING
      line[at] = (input[i - pre] as number) + dull * back
      if (++at === line.length) at = 0
      sum[i] = (sum[i] as number) + out
    }
  }
  for (const length of ALL_PASSES) {
    const line = new Float32Array(Math.round((length + spread) * sampleRate))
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

const both = (input: Float32Array, sampleRate: number, seconds: number): Stereo => [
  reverbSide(input, sampleRate, seconds, 0),
  reverbSide(input, sampleRate, seconds, SPREAD),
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

function clickResponse(sampleRate: number, seconds: number): Stereo {
  const click = new Float32Array(Math.ceil((seconds + PRE_DELAY + 0.1) * sampleRate))
  click[0] = 1
  return both(click, sampleRate, seconds)
}

/** What a single click sounds like in the room, to convolve with. */
export function reverbImpulse(sampleRate: number, seconds: number): Stereo {
  const impulse = clickResponse(sampleRate, seconds)
  return scale(impulse, level(impulse))
}

/** The level of the last room asked for: it is the same for every loop. */
let lastLevel = { room: '', value: 0 }

function roomLevel(sampleRate: number, seconds: number): number {
  const room = `${sampleRate}/${seconds}`
  if (lastLevel.room !== room) lastLevel = { room, value: level(clickResponse(sampleRate, seconds)) }
  return lastLevel.value
}

/** Only the reverb, without the sound itself. As long as the input, which is one channel. */
export function reverb(input: Float32Array, sampleRate: number, seconds: number): Stereo {
  return scale(both(input, sampleRate, seconds), roomLevel(sampleRate, seconds))
}
