// Turns a pattern into samples. Plain arithmetic, so the same pattern always gives the same loop.
import { DEFAULT_ECHO, DEFAULT_REVERB, echo, reverb, type Stereo } from '../effects/effects.ts'
import { barSeconds, beatSeconds } from '../engine/clock.ts'
import type { Grid } from '../model/types.ts'
import { patternSeconds, patternSteps, validatePattern } from './pattern.ts'
import { readTable, toneTable } from './tone.ts'
import type { Instrument, Pattern, Wave } from './types.ts'

/** Slow changes are worked out once per so many samples. */
const BLOCK = 16
/** A decay is over, at less than 1%, after its time. */
const FALL = 5
/** How far apart two detuned waves are, from 0 to 1. */
const WIDTH = 0.7
/** Of the overtones that make a sound metallic, next to its pitch. */
const METAL_RATIO = 3.53
const METAL_DEPTH = 0.9
/** Up to here the volume is left alone. Above it is pressed together, and never gets over 1. */
const KNEE = 0.7

export const pitchFrequency = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12)

/** What a sudden step in a wave needs around it, so that it doesn't bring false tones. */
function smoothStep(phase: number, by: number): number {
  if (phase < by) {
    const t = phase / by
    return t + t - t * t - 1
  }
  if (phase > 1 - by) {
    const t = (phase - 1) / by
    return t * t + t + t + 1
  }
  return 0
}

const fraction = (value: number) => value - Math.floor(value)

/** One sample. The phase is from 0 to 1, and moves on by `by` per sample. Every wave begins near 0 or where it jumps. */
function sample(wave: Wave, phase: number, by: number, table: Float32Array | null): number {
  switch (wave) {
    case 'own':
      return table ? readTable(table, phase) : 0
    case 'sine':
      return Math.sin(2 * Math.PI * phase)
    case 'triangle':
      return 1 - 4 * Math.abs(fraction(phase + 0.25) - 0.5)
    case 'saw':
      return 2 * phase - 1 - smoothStep(phase, by)
    case 'square':
      return (phase < 0.5 ? 1 : -1) + smoothStep(phase, by) - smoothStep(fraction(phase + 0.5), by)
  }
}

/** The same random numbers every time. */
function noiseSource(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 31 - 1
  }
}

/** One note that is held for `held` seconds, with what it sounds like after that. */
export function renderNote(instrument: Instrument, pitch: number, held: number, sampleRate: number): Stereo {
  const { wave, second, noise, metal, attack, decay, sustain, release, resonance } = instrument
  const length = Math.max(1, Math.ceil((held + release) * sampleRate))
  const left = new Float32Array(length)
  const right = new Float32Array(length)
  const hiss = noiseSource(pitch + 1)
  const base = pitchFrequency(pitch)
  const { tone } = instrument
  const own = wave === 'own' && tone ? tone : null
  // The second wave can be higher, so what is too high for that one is left out of both.
  const table = own && toneTable(own, base * (second > 0 ? Math.max(1, 2 ** (instrument.interval / 12)) : 1), sampleRate)
  /** A tone of several periods goes through them in one round. */
  const part = own ? 1 / own.cycles : 1
  const apart = second > 0 ? 2 ** (instrument.detune / 2400) : 1
  const ratios = [1 / apart, apart * 2 ** (instrument.interval / 12)] as const
  const loudness = instrument.volume / Math.sqrt(1 + second * second)
  // Two waves that differ go to two sides.
  const near = second > 0 && instrument.detune > 0 ? (1 + WIDTH) / 2 : 0.5
  const pan = [Math.sqrt(near * 2), Math.sqrt((1 - near) * 2)] as const
  const level = (time: number) =>
    time < attack ? time / attack : sustain + (1 - sustain) * Math.exp((-FALL * (time - attack)) / decay)
  const atRelease = level(held)
  const damp = 2 - 1.85 * resonance

  let first = 0
  let other = 0
  let overtone = 0
  let bent = 1
  let g = 0
  // The two halves of the filter's memory, for each side.
  let [l1, l2, r1, r2] = [0, 0, 0, 0]
  let [lowsLeft, lowsRight] = [0, 0]
  const follow = 1 - Math.exp((-2 * Math.PI * instrument.lowCut) / sampleRate)
  for (let i = 0; i < length; i++) {
    const time = i / sampleRate
    if (i % BLOCK === 0) {
      const drop = instrument.drop * Math.exp((-FALL * time) / instrument.dropTime)
      const wobble = instrument.wobble * Math.sin(2 * Math.PI * instrument.wobbleRate * time) * Math.min(1, time * 4)
      bent = 2 ** ((drop + wobble) / 12)
      const open = instrument.cutoff * 2 ** (instrument.sweep * Math.exp((-FALL * time) / instrument.sweepTime))
      g = Math.tan((Math.PI * Math.min(open, sampleRate * 0.45)) / sampleRate)
    }
    const by = Math.min(0.45, (base * bent) / sampleRate)
    const byFirst = by * ratios[0] * part
    const byOther = Math.min(0.45, by * ratios[1]) * part
    const metallic = metal > 0 ? metal * METAL_DEPTH * Math.exp((-FALL * time) / decay / 0.6) * Math.sin(2 * Math.PI * overtone) : 0
    const a = sample(wave, metal > 0 ? fraction(first + metallic * part) : first, byFirst, table) * (1 - noise)
    const b = second > 0 ? sample(wave, other, byOther, table) * second * (1 - noise) : 0
    const c = noise > 0 ? hiss() * noise : 0
    first = fraction(first + byFirst)
    other = fraction(other + byOther)
    overtone = fraction(overtone + by * ratios[0] * METAL_RATIO)

    const over = time - held
    const envelope = over <= 0 ? level(time) : atRelease * (1 - over / release) ** 2
    const gain = loudness * envelope

    // A state-variable low-pass, which stays calm while its cutoff moves.
    const share = 1 / (1 + g * (g + damp))
    const inLeft = a * pan[0] + b * pan[1] + c
    const bandLeft = share * (g * (inLeft - l2) + l1)
    const lowLeft = l2 + g * bandLeft
    l1 = 2 * bandLeft - l1
    l2 = 2 * lowLeft - l2
    lowsLeft += (lowLeft - lowsLeft) * follow
    left[i] = (lowLeft - lowsLeft) * gain
    const inRight = a * pan[1] + b * pan[0] + c
    const bandRight = share * (g * (inRight - r2) + r1)
    const lowRight = r2 + g * bandRight
    r1 = 2 * bandRight - r1
    r2 = 2 * lowRight - r2
    lowsRight += (lowRight - lowsRight) * follow
    right[i] = (lowRight - lowsRight) * gain
  }
  return [left, right]
}

function soften(value: number): number {
  const size = Math.abs(value)
  return size <= KNEE ? value : Math.sign(value) * (KNEE + (1 - KNEE) * Math.tanh((size - KNEE) / (1 - KNEE)))
}

/** The last round of a loop that has played often enough for its effect to settle in. */
function settled(loop: Float32Array, tail: number, run: (input: Float32Array) => readonly Float32Array[]): Float32Array[] {
  const rounds = 1 + Math.ceil(tail / loop.length)
  const input = new Float32Array(rounds * loop.length)
  for (let n = 0; n < rounds; n++) input.set(loop, n * loop.length)
  return run(input).map((side) => side.slice(-loop.length))
}

/**
 * The loop of a pattern, in two channels. What rings on past its end is at its start, so it repeats without a seam. Its length
 * is that of its bars, up to the next whole sample. Throws on a pattern that validatePattern rejects.
 */
export function renderPattern(pattern: Pattern, grid: Grid, sampleRate: number): Stereo {
  const problems = validatePattern(pattern)
  if (problems.length > 0) throw new Error(`The loop can't be made. ${problems.join('. ')}.`)
  const seconds = patternSeconds(pattern, grid)
  const exact = seconds * sampleRate
  const frames = Math.ceil(exact - 1e-3)
  const left = new Float32Array(frames)
  const right = new Float32Array(frames)
  const steps = patternSteps(pattern, grid)
  const stepSeconds = barSeconds(grid) / (grid.beatsPerBar * pattern.stepsPerBeat)

  const known = new Map<string, Stereo>()
  for (const { step, length, pitch, volume } of pattern.notes) {
    if (step >= steps) continue
    const held = Math.min(length, steps - step)
    const key = `${pitch}/${pattern.drums ? 0 : held}`
    let sound = known.get(key)
    if (!sound) {
      const drum = pattern.drums?.[pitch]
      const instrument = (drum?.instrument ?? pattern.instrument) as Instrument
      sound = renderNote(instrument, drum?.pitch ?? pitch, drum ? instrument.attack + instrument.decay : held * stepSeconds, sampleRate)
      known.set(key, sound)
    }
    const [fromLeft, fromRight] = sound
    const start = step * stepSeconds * sampleRate
    for (let from = 0, round = 0; from < fromLeft.length; round++) {
      // Every round starts where the loop does, which is not always on a whole sample.
      const at = round === 0 ? Math.round(start) : 0
      const first = round === 0 ? 0 : Math.round(round * exact - start)
      const count = Math.min(frames - at, fromLeft.length - first)
      for (let i = 0; i < count; i++) {
        left[at + i] = (left[at + i] as number) + (fromLeft[first + i] as number) * volume
        right[at + i] = (right[at + i] as number) + (fromRight[first + i] as number) * volume
      }
      from = Math.round((round + 1) * exact - start)
    }
  }

  const wet: { amount: number; sides: Float32Array[] }[] = []
  if (pattern.echo > 0) {
    const delay = DEFAULT_ECHO.beats * beatSeconds(grid)
    const tail = delay * 8 * sampleRate
    const run = (input: Float32Array) => [echo(input, sampleRate, delay, DEFAULT_ECHO.repeat)]
    wet.push({ amount: pattern.echo, sides: [left, right].flatMap((side) => settled(side, tail, run)) })
  }
  if (pattern.reverb > 0) {
    const middle = left.map((value, i) => (value + (right[i] as number)) / 2)
    const run = (input: Float32Array) => reverb(input, sampleRate, DEFAULT_REVERB.seconds)
    wet.push({ amount: pattern.reverb, sides: settled(middle, DEFAULT_REVERB.seconds * sampleRate, run) })
  }
  const out = [left, right].map((side, s) => side.map((dry, i) => soften(wet.reduce((sum, { amount, sides }) => sum + amount * (sides[s]?.[i] ?? 0), dry))))
  return [out[0] as Float32Array, out[1] as Float32Array]
}
