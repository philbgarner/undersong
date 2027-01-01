// Finds the beat of a recording.

export interface Tempo {
  bpm: number
  /** Where its first beat is, in seconds. Which beat of a bar that is, only ears can tell. */
  first: number
}

/** How often it is looked at how much louder the sound gets, per second. */
const RATE = 200
const SLOWEST = 70
const FASTEST = 180
/** The tempo is looked for in so many seconds from the middle, and then made exact with all of the recording. */
const PART = 45
/** Where most music is, and how little it takes to be far from that, in octaves. */
const USUAL = { bpm: 120, width: 0.9 }
/** A whole BPM that fits nearly as well as the best one is taken, as most music has one. */
const AS_GOOD = 0.97
/** What a beat and its halves and quarters count. */
const PARTS = [1, 0.6, 0.4]
/** At least this much of the sound's rises has to go along with the beat. */
const CLEAR = 0.15

/** How much louder the sound gets, over its whole length. Mostly quiet, with a peak where something is struck. */
function rises(samples: Float32Array, sampleRate: number): Float32Array {
  const hop = sampleRate / RATE
  const count = Math.floor(samples.length / hop)
  const out = new Float32Array(count)
  let before = 0
  for (let n = 0; n < count; n++) {
    let energy = 0
    const [from, to] = [Math.floor(n * hop), Math.floor((n + 1) * hop)]
    // The step from one sample to the next, so that a deep hum doesn't hide what is struck.
    for (let i = Math.max(1, from); i < to; i++) energy += ((samples[i] as number) - 0.9 * (samples[i - 1] as number)) ** 2
    const loud = Math.log10(1e-6 + energy / (to - from))
    out[n] = n === 0 ? 0 : Math.max(0, loud - before)
    // It is forgotten slowly, so that a sound that flutters is not struck again and again.
    before = Math.max(loud, before - 0.08)
    if (n === 0) before = loud
  }
  return out
}

/** How strongly something repeats so many times a second, and how far into its round it is at the start. */
function wave(values: Float32Array, hertz: number): { re: number; im: number } {
  const angle = (-2 * Math.PI * hertz) / RATE
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  let [re, im, x, y] = [0, 0, 1, 0]
  for (const value of values) {
    re += value * x
    im += value * y
    ;[x, y] = [x * cos - y * sin, x * sin + y * cos]
  }
  return { re, im }
}

/** The tempo of one channel of a recording that keeps its tempo, or null when it has no clear beat. */
export function findTempo(samples: Float32Array, sampleRate: number): Tempo | null {
  const values = rises(samples, sampleRate)
  const all = values.reduce((sum, value) => sum + value, 0)
  if (values.length < RATE * 2 || all === 0) return null
  const scoreIn = (values: Float32Array, all: number) => (bpm: number) => {
    const fit = PARTS.reduce((sum, part, n) => {
      const { re, im } = wave(values, (bpm / 60) * 2 ** n)
      return sum + part * Math.hypot(re, im)
    }, 0) / all
    return { fit, score: fit * Math.exp(-0.5 * (Math.log2(bpm / USUAL.bpm) / USUAL.width) ** 2) }
  }
  // In a long recording a tempo that is a little off fits nowhere, so the steps have to be smaller, the longer it is.
  const stepFor = (count: number) => Math.min(0.5, 12 / (count / RATE))
  const search = (scoreOf: ReturnType<typeof scoreIn>, from: number, to: number, step: number) => {
    let best = { bpm: 0, fit: 0, score: 0 }
    const consider = (bpm: number) => {
      const one = { bpm, ...scoreOf(bpm) }
      if (one.score > best.score) best = one
    }
    for (let bpm = from; bpm <= to; bpm += step) consider(bpm)
    for (let size = step / 2; size >= 0.005; size /= 2) {
      const { bpm } = best
      consider(bpm - size)
      consider(bpm + size)
    }
    return best
  }
  const middle = Math.max(0, Math.floor((values.length - PART * RATE) / 2))
  const part = values.subarray(middle, middle + PART * RATE)
  const rough = search(scoreIn(part, part.reduce((sum, value) => sum + value, 0) || 1), SLOWEST, FASTEST, stepFor(part.length))
  const scoreOf = scoreIn(values, all)
  const best = middle > 0 ? search(scoreOf, rough.bpm - stepFor(part.length), rough.bpm + stepFor(part.length), stepFor(values.length)) : rough
  if (best.fit < CLEAR) return null
  const whole = Math.round(best.bpm)
  const bpm = Math.abs(whole - best.bpm) < 1 && scoreOf(whole).score >= best.score * AS_GOOD ? whole : Math.round(best.bpm * 100) / 100
  const beat = 60 / bpm
  // The time around which the rises gather, and then the strongest place near to that.
  const { re, im } = wave(values, bpm / 60)
  const around = ((-Math.atan2(im, re) / (2 * Math.PI)) * beat + beat) % beat
  const beats = Math.floor(values.length / RATE / beat) - 1
  let first = { at: around, sum: -1 }
  for (let by = -0.06; by <= 0.06; by += 1 / RATE) {
    let sum = 0
    for (let n = 1; n < beats; n++) sum += values[Math.round((around + by + n * beat) * RATE)] ?? 0
    if (sum > first.sum) first = { at: around + by, sum }
  }
  const into = ((first.at % beat) + beat) % beat
  // One that is as good as at the start is at the start.
  return { bpm, first: beat - into < 2 / RATE ? 0 : Math.round(into * 1000) / 1000 }
}
