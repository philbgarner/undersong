// A tone made from a very short piece of any sound: repeated fast enough, it is a wave like any other, and can play every note.
import type { Tone } from './types.ts'

/** The numbers a tone is kept as, whatever its length was. */
export const TONE_SIZE = 2048
export const TONE_SECONDS = { min: 0.002, max: 0.06 }
export const TONE_CYCLES_MAX = 64
/** The wave is worked out on more points than it is kept with, so that reading between them does no harm. */
const TABLE_SIZE = 8192
/** How much of the end is blended into what comes before the start, so that it repeats without a click. */
const BLEND = 0.15
/** The pitches looked for, in Hz. */
const LOWEST = 40
const HIGHEST = 1500
/** How alike two periods must be to count as a pitch. */
const ALIKE = 0.8

function encode(values: Float32Array): string {
  const bytes = new Uint8Array(values.length * 2)
  const view = new DataView(bytes.buffer)
  values.forEach((value, i) => view.setInt16(i * 2, Math.round(value * 32767), true))
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text)
}

/** The wave of a tone, from -1 to 1. Null when its data is damaged. */
export function toneWave({ data }: Tone): Float32Array | null {
  let text: string
  try {
    text = atob(data)
  } catch {
    return null
  }
  if (text.length !== TONE_SIZE * 2) return null
  const view = new DataView(Uint8Array.from(text, (letter) => letter.charCodeAt(0)).buffer)
  return Float32Array.from({ length: TONE_SIZE }, (_, i) => view.getInt16(i * 2, true) / 32767)
}

/** Reads between two samples, along a curve through the four around them. */
function between(samples: Float32Array, at: number): number {
  const i = Math.floor(at)
  const t = at - i
  const get = (n: number) => samples[Math.max(0, Math.min(samples.length - 1, n))] ?? 0
  const [a, b, c, d] = [get(i - 1), get(i), get(i + 1), get(i + 2)]
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
}

/** The length of one period around `start`, in samples, or null where there is no clear pitch. */
function findPeriod(samples: Float32Array, sampleRate: number, start: number): number | null {
  const longest = Math.floor(sampleRate / LOWEST)
  const shortest = Math.max(2, Math.floor(sampleRate / HIGHEST))
  const from = Math.max(0, Math.min(start, samples.length - 2 * longest))
  const size = Math.min(longest, samples.length - from - longest)
  if (size < shortest * 2) return null
  const likeness = new Float32Array(longest + 1)
  for (let lag = shortest - 1; lag <= longest; lag++) {
    let [both, one, other] = [0, 0, 0]
    for (let i = from; i < from + size; i++) {
      const a = samples[i] as number
      const b = samples[i + lag] ?? 0
      both += a * b
      one += a * a
      other += b * b
    }
    likeness[lag] = one > 0 && other > 0 ? both / Math.sqrt(one * other) : 0
  }
  const isPeak = (lag: number) => likeness[lag]! >= likeness[lag - 1]! && likeness[lag]! > (likeness[lag + 1] ?? 0)
  const peaks = Array.from({ length: longest - shortest }, (_, i) => shortest + i).filter(isPeak)
  const best = Math.max(0, ...peaks.map((lag) => likeness[lag]!))
  if (best < ALIKE) return null
  // Two periods are as alike as one, so the shortest that is good enough counts.
  const lag = peaks.find((one) => likeness[one]! >= best * 0.95) as number
  const [a, b, c] = [likeness[lag - 1]!, likeness[lag]!, likeness[lag + 1]!]
  const bend = a - 2 * b + c
  return lag + (bend === 0 ? 0 : (a - c) / 2 / bend)
}

export interface Cut {
  /** Where the piece begins, in seconds. */
  start: number
  /** About how long it is. */
  seconds: number
  /** Make it a whole number of periods, where the sound has a pitch. Then it sounds most like where it came from. */
  fit: boolean
}

/** Cuts a tone out of one channel of sound. */
export function cutTone(samples: Float32Array, sampleRate: number, { start, seconds, fit }: Cut, name: string): Tone {
  const wanted = Math.max(TONE_SECONDS.min, Math.min(TONE_SECONDS.max, seconds)) * sampleRate
  const near = Math.max(0, Math.min(Math.round(start * sampleRate), samples.length - 1))
  const period = fit ? findPeriod(samples, sampleRate, near) : null
  const longest = TONE_SECONDS.max * sampleRate
  const cycles = period ? Math.max(1, Math.min(TONE_CYCLES_MAX, Math.floor(longest / period), Math.round(wanted / period))) : 1
  const length = period ? cycles * period : wanted
  const blend = length * BLEND
  // There must be room for the piece, and for what is blended into its end.
  const from = Math.max(blend, Math.min(near, samples.length - length - 1))
  const wave = Float32Array.from({ length: TONE_SIZE }, (_, i) => {
    const at = (i / TONE_SIZE) * length
    const share = Math.max(0, (at - (length - blend)) / blend)
    return between(samples, from + at) * (1 - share) + (share > 0 ? between(samples, from + at - length) * share : 0)
  })
  const middle = wave.reduce((sum, value) => sum + value, 0) / TONE_SIZE
  const peak = wave.reduce((most, value) => Math.max(most, Math.abs(value - middle)), 0)
  return { name, cycles, data: encode(wave.map((value) => (peak > 1e-5 ? (value - middle) / peak : 0))) }
}

/** Where a sound is loudest, in seconds: a good place to cut first. */
export function loudestAt(samples: Float32Array, sampleRate: number): number {
  const size = Math.max(1, Math.round(0.05 * sampleRate))
  let best = 0
  let at = 0
  for (let from = 0; from + size <= samples.length; from += size) {
    let energy = 0
    for (let i = from; i < from + size; i++) energy += (samples[i] as number) ** 2
    if (energy > best) [best, at] = [energy, from]
  }
  return at / sampleRate
}

/** A Fourier transform in place, of a power of two of numbers. */
function transform(re: Float64Array, im: Float64Array, direction: 1 | -1) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j]!, re[i]!]
      ;[im[i], im[j]] = [im[j]!, im[i]!]
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size / 2
    for (let k = 0; k < half; k++) {
      const angle = (-direction * 2 * Math.PI * k) / size
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
      for (let p = k; p < n; p += size) {
        const q = p + half
        const r = re[q]! * cos - im[q]! * sin
        const s = re[q]! * sin + im[q]! * cos
        re[q] = re[p]! - r
        im[q] = im[p]! - s
        re[p] = re[p]! + r
        im[p] = im[p]! + s
      }
    }
  }
}

/** The overtones of the last tone used: every note of a loop needs the same. */
let lastOvertones: { data: string; re: Float64Array; im: Float64Array } | null = null

function overtonesOf(tone: Tone) {
  if (lastOvertones?.data === tone.data) return lastOvertones
  const re = Float64Array.from(toneWave(tone) ?? new Float32Array(TONE_SIZE))
  const im = new Float64Array(TONE_SIZE)
  transform(re, im, 1)
  lastOvertones = { data: tone.data, re, im }
  return lastOvertones
}

/** The wave for one pitch, without the overtones that are too high for the sample rate: those would come back as false tones. */
export function toneTable(tone: Tone, frequency: number, sampleRate: number): Float32Array {
  const { re, im } = overtonesOf(tone)
  const highest = Math.min(TONE_SIZE / 2 - 1, Math.floor((sampleRate * 0.47 * tone.cycles) / frequency))
  const outRe = new Float64Array(TABLE_SIZE)
  const outIm = new Float64Array(TABLE_SIZE)
  for (let k = 1; k <= highest; k++) {
    outRe[k] = re[k]!
    outIm[k] = im[k]!
    outRe[TABLE_SIZE - k] = re[TONE_SIZE - k]!
    outIm[TABLE_SIZE - k] = im[TONE_SIZE - k]!
  }
  transform(outRe, outIm, -1)
  return Float32Array.from(outRe, (value) => value / TONE_SIZE)
}

export function readTable(table: Float32Array, phase: number): number {
  const at = phase * table.length
  const i = Math.floor(at)
  const one = table[i % table.length] as number
  return one + ((table[(i + 1) % table.length] as number) - one) * (at - i)
}
