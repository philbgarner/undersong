import { expect, it } from 'vitest'
import { createPattern, findTempo, PRESETS, putNote, renderPattern } from './index.ts'

const RATE = 16000

/** Some bars of drums at a tempo, which begin after some silence. */
function drums(bpm: number, silence: number, bars = 8): Float32Array {
  let pattern = createPattern(PRESETS.find(({ id }) => id === 'drums'), { bars })
  for (let beat = 0; beat < bars * 4; beat++) {
    pattern = putNote(pattern, { step: beat * 4, length: 1, pitch: beat % 2, volume: 1 })
    pattern = putNote(pattern, { step: beat * 4 + 2, length: 1, pitch: 3, volume: 0.6 })
  }
  const [left] = renderPattern(pattern, { bpm, beatsPerBar: 4 }, RATE)
  const sound = new Float32Array(left.length + Math.round(silence * RATE))
  sound.set(left, Math.round(silence * RATE))
  return sound
}

it('finds the tempo and the first beat of a recording', () => {
  for (const [bpm, silence] of [[120, 0], [93, 0.31], [140, 0.2], [128.5, 0.1], [174, 0.25]] as const) {
    const found = findTempo(drums(bpm, silence), RATE)!
    expect(Math.abs(found.bpm - bpm), `${bpm}`).toBeLessThan(0.06)
    const beat = 60 / bpm
    const off = Math.abs(found.first - silence) % beat
    expect(Math.min(off, beat - off), `${bpm}`).toBeLessThan(0.012)
  }
})

it('finds none where nothing is struck', () => {
  expect(findTempo(new Float32Array(RATE * 10), RATE)).toBeNull()
  expect(findTempo(new Float32Array(10), RATE)).toBeNull()
  expect(findTempo(Float32Array.from({ length: RATE * 10 }, (_, i) => Math.sin(i / 20)), RATE)).toBeNull()
})
