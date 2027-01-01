// What an editor needs to cut loops out of a recording: how high its sounds are over time, and where a loop can be.
import type { BeatRange } from '../engine/engine.ts'
import { transform } from './tone.ts'

/** As many samples as are looked at together: enough to tell low notes apart, and few enough to see a beat. */
const WINDOW = 2048
const SILENT = -120

interface Picture {
  /** In seconds. Before the start and after the end of the sound it is silent. */
  from: number
  to: number
  columns: number
  rows: number
  /** In hertz. The rows between them are evenly spread for the ear. */
  lowest: number
  highest: number
}

/** How loud each part of the sound is, in decibels, where 0 is a full tone. Column after column, each from its lowest row up. */
export function spectrogram(samples: Float32Array, sampleRate: number, { from, to, columns, rows, lowest, highest }: Picture): Float32Array {
  const picture = new Float32Array(columns * rows).fill(SILENT)
  const hann = Float64Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW))
  const [re, im, size] = [new Float64Array(WINDOW), new Float64Array(WINDOW), new Float64Array(WINDOW / 2 + 1)]
  const binAt = (row: number) => Math.min(WINDOW / 2, (lowest * (highest / lowest) ** (row / rows) * WINDOW) / sampleRate)
  const between = (bin: number) => {
    const i = Math.min(WINDOW / 2 - 1, Math.floor(bin))
    return (size[i] as number) + ((size[i + 1] as number) - (size[i] as number)) * (bin - i)
  }
  for (let column = 0; column < columns; column++) {
    const middle = Math.round((from + ((column + 0.5) / columns) * (to - from)) * sampleRate)
    const first = middle - WINDOW / 2
    if (first + WINDOW <= 0 || first >= samples.length) continue
    for (let i = 0; i < WINDOW; i++) re[i] = (samples[first + i] ?? 0) * (hann[i] as number)
    im.fill(0)
    transform(re, im, 1)
    // The window takes half of a tone away, and the other half of it is at the negative frequencies.
    for (let bin = 0; bin < size.length; bin++) size[bin] = Math.hypot(re[bin] as number, im[bin] as number) / (WINDOW / 4)
    for (let row = 0; row < rows; row++) {
      const [low, high] = [binAt(row), binAt(row + 1)]
      let most = Math.max(between(low), between(high))
      for (let bin = Math.ceil(low); bin <= high; bin++) most = Math.max(most, size[bin] as number)
      picture[column * rows + row] = Math.max(SILENT, 20 * Math.log10(most + 1e-9))
    }
  }
  return picture
}

/** The beats from one to another as a loop, which has whole bars: as many as are needed for all of them, in a recording of `total` beats. */
export function wholeBars({ from, to }: BeatRange, beatsPerBar: number, total: number): BeatRange {
  const most = Math.max(1, Math.floor(total / beatsPerBar))
  const length = Math.min(most, Math.max(1, Math.ceil((to - from) / beatsPerBar - 1e-6))) * beatsPerBar
  const first = Math.max(0, Math.min(Math.round(from), total - length))
  return { from: first, to: first + length }
}
