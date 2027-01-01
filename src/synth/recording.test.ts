import { expect, it } from 'vitest'
import { sliceLoop } from '../effects/slice.ts'
import { createArrangement, mixArrangement, setHeard, spectrogram, wholeBars } from './index.ts'

const RATE = 8000

it('cuts a loop out of a recording, without a seam', () => {
  const sound = Float32Array.from({ length: 4 * RATE }, (_, i) => Math.sin((2 * Math.PI * 101.3 * i) / RATE))
  const [loop] = sliceLoop([sound], RATE, 1, 1.5) as [Float32Array]
  expect(loop.length).toBe(1.5 * RATE)
  expect([...loop.subarray(0, 100)]).toEqual([...sound.subarray(RATE, RATE + 100)])
  const step = Math.max(...sound.map((value, i) => Math.abs(value - (sound[i - 1] ?? 0))))
  expect(Math.abs((loop.at(-1) as number) - (loop[0] as number))).toBeLessThan(step * 1.5)
  // Past the end of the recording there is silence.
  expect(sliceLoop([sound], RATE, 3.5, 1)[0]!.subarray(0.5 * RATE, 0.9 * RATE).every((value) => value === 0)).toBe(true)
})

it('mixes a loop that is cut out of a recording into an arrangement', () => {
  // Every second is louder than the one before.
  const sound = Float32Array.from({ length: 8 * RATE }, (_, i) => (Math.floor(i / RATE) + 1) / 10)
  const arrangement = setHeard(createArrangement(2), { stem: 'a', volume: 1 }, 0, 1, true)
  const [left] = mixArrangement(arrangement, { bpm: 240, beatsPerBar: 4 }, RATE, new Map([['a', { channels: [sound], from: 3, bars: 1 }]]))
  expect(left.length).toBe(2 * RATE)
  expect(left[RATE / 2]).toBeCloseTo(0.4)
  expect(left[RATE * 1.5]).toBeCloseTo(0.4)
})

it('shows how high a sound is', () => {
  const sound = Float32Array.from({ length: 2 * RATE }, (_, i) => (i < RATE ? 0 : 0.5 * Math.sin((2 * Math.PI * 1000 * i) / RATE)))
  const rows = 20
  const picture = spectrogram(sound, RATE, { from: 0, to: 2, columns: 4, rows, lowest: 100, highest: 3200 })
  const loudest = (column: number) => {
    const part = [...picture.subarray(column * rows, (column + 1) * rows)]
    return { row: part.indexOf(Math.max(...part)), db: Math.max(...part) }
  }
  expect(loudest(0).db).toBe(-120)
  // 1000 Hz is 3.32 of 5 octaves up.
  expect(loudest(3).row).toBe(13)
  expect(loudest(3).db).toBeGreaterThan(-8)
  expect(loudest(3).db).toBeLessThan(-5)
})

it('makes whole bars of the beats that are chosen', () => {
  expect(wholeBars({ from: 5, to: 6 }, 4, 64)).toEqual({ from: 5, to: 9 })
  expect(wholeBars({ from: 5, to: 9 }, 4, 64)).toEqual({ from: 5, to: 9 })
  expect(wholeBars({ from: 5, to: 10 }, 4, 64)).toEqual({ from: 5, to: 13 })
  expect(wholeBars({ from: 62, to: 64 }, 4, 64)).toEqual({ from: 60, to: 64 })
  expect(wholeBars({ from: 0, to: 64 }, 4, 64)).toEqual({ from: 0, to: 64 })
})
