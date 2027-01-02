// Turns a pattern into samples. Plain arithmetic, so the same pattern always gives the same loop.
import { echo, echoRepeats, echoSeconds, reverb, type Stereo } from '../effects/effects.ts'
import { withoutSilence } from '../effects/tail.ts'
import { barSeconds, beatSeconds } from '../engine/clock.ts'
import type { Grid } from '../model/types.ts'
import { loopEcho, loopReverb } from './arrangement.ts'
import { chordAbove } from './chords.ts'
import { hasSend, patternSeconds, patternSteps, validatePattern } from './pattern.ts'
import { readTable, toneTable } from './tone.ts'
import type { Drum, Instrument, Note, Pattern, Wave } from './types.ts'

/** Slow changes are worked out once per so many samples. */
const BLOCK = 16
/** A decay is over, at less than 1%, after its time. */
const FALL = 5
/** How far apart two detuned waves are, from 0 to 1. */
const WIDTH = 0.7
/** Of the overtones that make a sound metallic, next to its pitch. */
const METAL_RATIO = 3.53
const METAL_DEPTH = 0.9
/** How fast the vibrato of a note is, per second. */
const VIBRATO_RATE = 6
/** A note that is cut off fades this long, so that it doesn't click. */
const CUT_FADE = 0.004
/** At least this part of a note is left when it begins later. */
const LEFT_AFTER_DELAY = 0.1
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

/** What an effect makes of a note, over the seconds since it began. */
interface Shaping {
  /** In semitones. */
  bend?(time: number): number
  /** The highest that `bend` gets. */
  highest?: number
  /** As a factor for the volume. */
  gain?(time: number): number
  /** When it is silent, whatever is left of it. */
  end?: number
  /** How long the noise is held, where that isn't as long as the waves. */
  noiseHeld?: number
}

/** The volume over the seconds of a note that is held for `held` of them. */
function envelopeOf(attack: number, decay: number, sustain: number, release: number, held: number): (time: number) => number {
  const level = (time: number) => (time < attack ? time / attack : sustain + (1 - sustain) * Math.exp((-FALL * (time - attack)) / decay))
  const atRelease = level(held)
  return (time) => (time <= held ? level(time) : atRelease * Math.max(0, 1 - (time - held) / release) ** 2)
}

/** One note that is held for `held` seconds, with what it sounds like after that. */
export function renderNote(instrument: Instrument, pitch: number, held: number, sampleRate: number, shaping: Shaping = {}): Stereo {
  const { wave, second, waves, noise, metal, decay, resonance } = instrument
  const { bend, gain: shape, end = Infinity, noiseHeld = held } = shaping
  const rings = Math.max(held + instrument.release, noise > 0 ? noiseHeld + instrument.noiseRelease : 0)
  const length = Math.max(1, Math.ceil(Math.min(rings, end) * sampleRate))
  const left = new Float32Array(length)
  const right = new Float32Array(length)
  const hiss = noiseSource(pitch + 1)
  const base = pitchFrequency(pitch)
  const { tone } = instrument
  const own = wave === 'own' && tone ? tone : null
  // The second wave can be higher, so what is too high for that one is left out of both.
  const table = own && toneTable(own, base * 2 ** ((shaping.highest ?? 0) / 12) * (second > 0 ? Math.max(1, 2 ** (instrument.interval / 12)) : 1), sampleRate)
  /** A tone of several periods goes through them in one round. */
  const part = own ? 1 / own.cycles : 1
  const apart = second > 0 ? 2 ** (instrument.detune / 2400) : 1
  const ratios = [1 / apart, apart * 2 ** (instrument.interval / 12)] as const
  const loudness = instrument.volume / Math.sqrt(1 + second * second)
  // Two waves that differ go to two sides.
  const near = second > 0 && instrument.detune > 0 ? (1 + WIDTH) / 2 : 0.5
  const pan = [Math.sqrt(near * 2), Math.sqrt((1 - near) * 2)] as const
  const waveLevel = envelopeOf(instrument.attack, decay, instrument.sustain, instrument.release, held)
  const noiseLevel = envelopeOf(instrument.noiseAttack, instrument.noiseDecay, instrument.noiseSustain, instrument.noiseRelease, noiseHeld)
  const damp = 2 - 1.85 * resonance

  let first = 0
  let other = 0
  let overtone = 0
  let bent = 1
  let g = 0
  // The two halves of the filter's memory, for each side.
  let [l1, l2, r1, r2] = [0, 0, 0, 0]
  // The noise has a filter of its own, as its volume moves by itself after that. It is the same on both sides.
  let [n1, n2, lowsNoise] = [0, 0, 0]
  let [lowsLeft, lowsRight] = [0, 0]
  const follow = 1 - Math.exp((-2 * Math.PI * instrument.lowCut) / sampleRate)
  for (let i = 0; i < length; i++) {
    const time = i / sampleRate
    if (i % BLOCK === 0) {
      const drop = instrument.drop * Math.exp((-FALL * time) / instrument.dropTime)
      const wobble = instrument.wobble * Math.sin(2 * Math.PI * instrument.wobbleRate * time) * Math.min(1, time * 4)
      bent = 2 ** ((drop + wobble + (bend ? bend(time) : 0)) / 12)
      const open = instrument.cutoff * 2 ** (instrument.sweep * Math.exp((-FALL * time) / instrument.sweepTime))
      g = Math.tan((Math.PI * Math.min(open, sampleRate * 0.45)) / sampleRate)
    }
    const by = Math.min(0.45, (base * bent) / sampleRate)
    const byFirst = by * ratios[0] * part
    const byOther = Math.min(0.45, by * ratios[1]) * part
    const metallic = metal > 0 ? metal * METAL_DEPTH * Math.exp((-FALL * time) / decay / 0.6) * Math.sin(2 * Math.PI * overtone) : 0
    const a = sample(wave, metal > 0 ? fraction(first + metallic * part) : first, byFirst, table) * waves
    const b = second > 0 ? sample(wave, other, byOther, table) * second * waves : 0
    first = fraction(first + byFirst)
    other = fraction(other + byOther)
    overtone = fraction(overtone + by * ratios[0] * METAL_RATIO)

    const loud = loudness * (shape ? shape(time) : 1) * Math.min(1, (end - time) / CUT_FADE)
    const gain = loud * waveLevel(time)

    // A state-variable low-pass, which stays calm while its cutoff moves.
    const share = 1 / (1 + g * (g + damp))
    const inLeft = a * pan[0] + b * pan[1]
    const bandLeft = share * (g * (inLeft - l2) + l1)
    const lowLeft = l2 + g * bandLeft
    l1 = 2 * bandLeft - l1
    l2 = 2 * lowLeft - l2
    lowsLeft += (lowLeft - lowsLeft) * follow
    const inRight = a * pan[1] + b * pan[0]
    const bandRight = share * (g * (inRight - r2) + r1)
    const lowRight = r2 + g * bandRight
    r1 = 2 * bandRight - r1
    r2 = 2 * lowRight - r2
    lowsRight += (lowRight - lowsRight) * follow
    let hissing = 0
    if (noise > 0) {
      const band = share * (g * (hiss() * noise - n2) + n1)
      const low = n2 + g * band
      n1 = 2 * band - n1
      n2 = 2 * low - n2
      lowsNoise += (low - lowsNoise) * follow
      hissing = (low - lowsNoise) * loud * noiseLevel(time)
    }
    left[i] = (lowLeft - lowsLeft) * gain + hissing
    right[i] = (lowRight - lowsRight) * gain + hissing
  }
  return [left, right]
}

/** How far the note before is from this one, in semitones. The first of a loop comes after its last. */
function fromBefore({ notes }: Pattern, { step, pitch }: Note, steps: number): number {
  const others = notes.filter((note) => note.step !== step && note.step < steps)
  const earlier = others.filter((note) => note.step < step)
  const last = Math.max(...(earlier.length > 0 ? earlier : others).map((note) => note.step))
  // Of a chord, the nearest one.
  return others.filter((note) => note.step === last).map((note) => note.pitch - pitch).sort((a, b) => Math.abs(a) - Math.abs(b))[0] ?? 0
}

/** One note of a pattern as it sounds in its loop, with its effect. From its step on, at full volume. */
export function renderPatternNote(pattern: Pattern, note: Note, grid: Grid, sampleRate: number): Stereo {
  const drum = pattern.drums?.[note.pitch]
  const instrument = (drum?.instrument ?? pattern.instrument) as Instrument
  const pitch = drum?.pitch ?? note.pitch
  const steps = patternSteps(pattern, grid)
  const beat = beatSeconds(grid)
  const lasts = (Math.min(note.length, steps - note.step) * beat) / pattern.stepsPerBeat
  // A drum is held until it has died away, its noise and the rest each in their own time.
  const [wavesHeld, noiseHeld] = drum ? [instrument.attack + instrument.decay, instrument.noiseAttack + instrument.noiseDecay] : [lasts, lasts]
  const held = drum && instrument.noise > 0 ? Math.max(wavesHeld, noiseHeld) : wavesHeld
  const { kind, amount = 0 } = note.effect ?? {}
  const render = (shaping?: Shaping, seconds = held) =>
    drum ? renderNote(instrument, pitch, wavesHeld, sampleRate, { ...shaping, noiseHeld }) : renderNote(instrument, pitch, seconds, sampleRate, shaping)
  /** Several sounds, each from its own time on. */
  const inOrder = (sounds: readonly { at: number; sound: Stereo }[]): Stereo => {
    const placed = sounds.map(({ at, sound }) => ({ first: Math.round(at * sampleRate), sound }))
    const side = (s: 0 | 1) => {
      const out = new Float32Array(Math.max(...placed.map(({ first, sound }) => first + sound[s].length)))
      for (const { first, sound } of placed) sound[s].forEach((value, i) => (out[first + i] = (out[first + i] as number) + value))
      return out
    }
    return [side(0), side(1)]
  }
  switch (kind) {
    case undefined:
      return render()
    case 'slide': {
      const away = fromBefore(pattern, note, steps)
      const seconds = Math.min(amount, held)
      return render({ bend: (time) => away * Math.max(0, 1 - time / seconds), highest: Math.max(0, away) })
    }
    case 'arpeggio': {
      const [third, fifth] = chordAbove(pattern, pitch)
      const round = [0, third, fifth]
      return render({ bend: (time) => round[Math.floor(time * amount) % 3] as number, highest: fifth })
    }
    case 'vibrato':
      return render({ bend: (time) => amount * Math.sin(2 * Math.PI * VIBRATO_RATE * time), highest: amount })
    case 'retrigger': {
      const apart = beat / amount
      const count = Math.max(1, Math.ceil(lasts / apart - 1e-6))
      // Each one ends where the next begins. The last rings on.
      const again = render({ end: apart }, drum ? held : apart)
      const last = render({}, drum ? held : lasts - (count - 1) * apart)
      return inOrder(Array.from({ length: count }, (_, i) => ({ at: i * apart, sound: i === count - 1 ? last : again })))
    }
    case 'fade-in':
      return render({ gain: (time) => Math.min(1, time / (amount * held)) ** 2 })
    case 'fade-out':
      return render({ gain: (time) => Math.min(1, Math.max(0, (held - time) / (amount * held))) ** 2, end: held })
    case 'cut':
      return render({ end: amount * held })
    case 'delay': {
      const late = drum ? amount * beat : Math.min(amount * beat, held * (1 - LEFT_AFTER_DELAY))
      return inOrder([{ at: late, sound: render({}, drum ? held : held - late) }])
    }
  }
}

function soften(value: number): number {
  const size = Math.abs(value)
  return size <= KNEE ? value : Math.sign(value) * (KNEE + (1 - KNEE) * Math.tanh((size - KNEE) / (1 - KNEE)))
}

/** A loop, and how it sounds the first time around, when nothing rings on into it from its own end. */
export interface Rounds {
  loop: Stereo
  first: Stereo
}

/** What goes where, before the effects. All three are the same sound unless the drums of a kit differ in how much they send. */
interface Buses {
  dry: Stereo
  toEcho: Stereo
  toReverb: Stereo
}

function addPart(target: Stereo, at: number, sound: Stereo, first: number, count: number, volume: number) {
  target.forEach((side, s) => {
    const from = sound[s as 0 | 1]
    for (let i = 0; i < count; i++) side[at + i] = (side[at + i] as number) + (from[first + i] as number) * volume
  })
}

/** Puts echo and reverb on. In a loop, they ring on from its end into its start. */
function finish({ dry, toEcho, toReverb }: Buses, pattern: Pattern, grid: Grid, sampleRate: number, isLoop: boolean): Stereo {
  const { echo: repeats, reverb: room } = pattern
  const wet: { amount: number; sides: readonly Float32Array[] }[] = []
  if (hasSend(pattern, 'echo')) {
    const seconds = echoSeconds(repeats, beatSeconds(grid))
    wet.push({ amount: repeats.amount, sides: toEcho.map((side) => (isLoop ? loopEcho : echo)(side, sampleRate, seconds, repeats.repeat)) })
  }
  if (hasSend(pattern, 'reverb')) {
    const middle = toReverb[0].map((value, i) => (value + (toReverb[1][i] as number)) / 2)
    wet.push({ amount: room.amount, sides: (isLoop ? loopReverb : reverb)(middle, sampleRate, room) })
  }
  const [left, right] = dry.map((side, s) => side.map((value, i) => soften(wet.reduce((sum, { amount, sides }) => sum + amount * (sides[s]?.[i] ?? 0), value))))
  return [left as Float32Array, right as Float32Array]
}

interface Placed {
  sound: Stereo
  /** In samples, not always a whole number. */
  start: number
  volume: number
  pitch: number
  drum: Drum | undefined
}

/** Every note of a pattern, and where it goes. */
function placeNotes(pattern: Pattern, grid: Grid, sampleRate: number): Placed[] {
  const problems = validatePattern(pattern)
  if (problems.length > 0) throw new Error(`The loop can't be made. ${problems.join('. ')}.`)
  const { drums } = pattern
  const steps = patternSteps(pattern, grid)
  const stepSeconds = barSeconds(grid) / (grid.beatsPerBar * pattern.stepsPerBeat)
  const known = new Map<string, Stereo>()
  return pattern.notes.filter(({ step, pitch }) => step < steps && !drums?.[pitch]?.muted).map((note) => {
    const { step, length, pitch, volume, effect } = note
    const held = Math.min(length, steps - step)
    // Nearly all notes sound like another one, and are made only once. A slide also depends on the note before.
    const how = effect ? `/${held}/${effect.kind}/${effect.amount}/${effect.kind === 'slide' ? fromBefore(pattern, note, steps) : ''}` : ''
    const key = `${pitch}/${drums ? 0 : held}${how}`
    const sound = known.get(key) ?? renderPatternNote(pattern, note, grid, sampleRate)
    known.set(key, sound)
    return { sound, start: step * stepSeconds * sampleRate, volume, pitch, drum: drums?.[pitch] }
  })
}

function emptyBuses(pattern: Pattern, frames: number): Buses {
  const { drums } = pattern
  const silence = (): Stereo => [new Float32Array(frames), new Float32Array(frames)]
  const dry = silence()
  return {
    dry,
    toEcho: hasSend(pattern, 'echo') && drums?.some((drum) => drum.echo !== 1) ? silence() : dry,
    toReverb: hasSend(pattern, 'reverb') && drums?.some((drum) => drum.reverb !== 1) ? silence() : dry,
  }
}

function addNote({ dry, toEcho, toReverb }: Buses, { sound, volume, drum }: Placed, at: number, begin: number, count: number) {
  addPart(dry, at, sound, begin, count, volume)
  if (toEcho !== dry && drum) addPart(toEcho, at, sound, begin, count, volume * drum.echo)
  if (toReverb !== dry && drum) addPart(toReverb, at, sound, begin, count, volume * drum.reverb)
}

function build(pattern: Pattern, grid: Grid, sampleRate: number, withFirst: boolean): { loop: Stereo; first: Stereo | null } {
  const notes = placeNotes(pattern, grid, sampleRate)
  const exact = patternSeconds(pattern, grid) * sampleRate
  const frames = Math.ceil(exact - 1e-3)
  const loop = emptyBuses(pattern, frames)
  const first = withFirst ? emptyBuses(pattern, frames) : null
  for (const note of notes) {
    const { sound, start } = note
    for (let from = 0, round = 0; from < sound[0].length; round++) {
      // Every round starts where the loop does, which is not always on a whole sample.
      const at = round === 0 ? Math.round(start) : 0
      const begin = round === 0 ? 0 : Math.round(round * exact - start)
      const count = Math.min(frames - at, sound[0].length - begin)
      for (const buses of first && round === 0 ? [loop, first] : [loop]) addNote(buses, note, at, begin, count)
      from = Math.round((round + 1) * exact - start)
    }
  }
  return { loop: finish(loop, pattern, grid, sampleRate, true), first: first && finish(first, pattern, grid, sampleRate, false) }
}

/**
 * A pattern played once, in two channels, with all that rings on after its last bar. For a file: a player that knows how many bars
 * the loop has, as a stem's `bars` tells the engine, repeats it without a seam and starts it without the tail.
 */
export function renderWithTail(pattern: Pattern, grid: Grid, sampleRate: number): Stereo {
  const notes = placeNotes(pattern, grid, sampleRate)
  const { echo: repeats, reverb: room } = pattern
  const frames = Math.ceil(patternSeconds(pattern, grid) * sampleRate - 1e-3)
  const dry = notes.reduce((end, { sound, start }) => Math.max(end, Math.round(start) + sound[0].length), frames)
  const wet = Math.max(hasSend(pattern, 'echo') ? echoSeconds(repeats, beatSeconds(grid)) * echoRepeats(repeats.repeat) : 0, hasSend(pattern, 'reverb') ? room.seconds : 0)
  const buses = emptyBuses(pattern, dry + Math.ceil(wet * sampleRate))
  for (const note of notes) addNote(buses, note, Math.round(note.start), 0, note.sound[0].length)
  return withoutSilence(finish(buses, pattern, grid, sampleRate, false), frames)
}

/**
 * The loop of a pattern, in two channels. What rings on past its end is at its start, so it repeats without a seam. Its length
 * is that of its bars, up to the next whole sample. Throws on a pattern that validatePattern rejects.
 */
export const renderPattern = (pattern: Pattern, grid: Grid, sampleRate: number): Stereo => build(pattern, grid, sampleRate, false).loop

/** How many levels of a drum there are for each second of its loop. */
export const DRUM_LEVEL_RATE = 60

/**
 * How loud each drum of a kit is over its loop, for a meter: its highest sample in every part of it, from 0 to about 1. Without the echo
 * and the reverb, which the drums share. Empty without drums.
 */
export function drumLevels(pattern: Pattern, grid: Grid, sampleRate: number): Float32Array[] {
  const count = Math.max(1, Math.ceil(patternSeconds(pattern, grid) * DRUM_LEVEL_RATE - 1e-3))
  const levels = (pattern.drums ?? []).map(() => new Float32Array(count))
  const peaks = new Map<Stereo, Float32Array>()
  const size = sampleRate / DRUM_LEVEL_RATE
  for (const { sound, start, volume, pitch } of pattern.drums ? placeNotes(pattern, grid, sampleRate) : []) {
    let peak = peaks.get(sound)
    if (!peak) {
      peak = new Float32Array(Math.ceil(sound[0].length / size))
      for (const side of sound) side.forEach((value, i) => {
        const at = Math.floor(i / size)
        ;(peak as Float32Array)[at] = Math.max((peak as Float32Array)[at] as number, Math.abs(value))
      })
      peaks.set(sound, peak)
    }
    const level = levels[pitch] as Float32Array
    const from = Math.round(start / size)
    peak.forEach((value, i) => {
      const at = (from + i) % count
      level[at] = Math.max(level[at] as number, value * volume)
    })
  }
  return levels
}

/** The same, and next to it the first time around, for a player that can tell them apart, as the engine can. */
export function renderRounds(pattern: Pattern, grid: Grid, sampleRate: number): Rounds {
  const { loop, first } = build(pattern, grid, sampleRate, true)
  return { loop, first: first as Stereo }
}
