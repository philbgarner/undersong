import { describe, expect, it } from 'vitest'
import type { Stereo } from '../effects/effects.ts'
import { parseProject, serializeProject } from '../model/project.ts'
import {
  chordAt, chordName, cutTone, fillChords, progressionsFor, setChord, startChords, toneWave, writeChords,
  createPattern, isInScale, noteAt, patternSeconds, pitchName, PRESETS, putNote, removeNote, renderNote, renderPattern, setBars, setKey,
  setStepsPerBeat, validatePattern, withPreset, type Note, type Pattern,
} from './index.ts'

const RATE = 48000
const grid = { bpm: 120, beatsPerBar: 4 }
const preset = (id: string) => PRESETS.find((one) => one.id === id)!
const note = (step: number, pitch: number, length = 1): Note => ({ step, pitch, length, volume: 1 })
const steps = ({ notes }: Pattern) => notes.map(({ step, pitch, length }) => [step, pitch, length])
const peak = (sound: Stereo) => Math.max(...sound.map((side) => side.reduce((most, one) => Math.max(most, Math.abs(one)), 0)))

describe('notes', () => {
  const empty = createPattern(preset('pluck'))

  it('make room for each other on the same pitch only', () => {
    const pattern = [note(0, 60, 8), note(4, 60, 2), note(4, 62)].reduce(putNote, empty)
    expect(steps(pattern)).toEqual([[0, 60, 4], [4, 60, 2], [4, 62, 1]])
    expect(noteAt(pattern, 5, 60)?.step).toBe(4)
    expect(steps(removeNote(pattern, 4, 60))).toEqual([[0, 60, 4], [4, 62, 1]])
  })

  it('repeat when the loop gets longer, and are cut when it gets shorter', () => {
    const one = putNote({ ...empty, bars: 1 }, note(12, 60, 4))
    expect(steps(setBars(one, 3, grid))).toEqual([[12, 60, 4], [28, 60, 4], [44, 60, 4]])
    expect(steps(setBars(setBars(one, 3, grid), 1, grid))).toEqual(steps(one))
  })

  it('stay in time on another grid', () => {
    const pattern = [note(0, 60), note(4, 60, 4)].reduce(putNote, empty)
    expect(steps(setStepsPerBeat(pattern, 2))).toEqual([[0, 60, 1], [2, 60, 2]])
  })

  it('keep their shape in another key', () => {
    const minor = [note(0, 69), note(1, 72), note(2, 76)].reduce(putNote, { ...empty, scale: 'minor' })
    expect(steps(setKey(minor, 9, 'major')).map(([, pitch]) => pitch)).toEqual([69, 73, 76])
    expect(steps(setKey(minor, 11, 'minor')).map(([, pitch]) => pitch)).toEqual([71, 74, 78])
    const five = setKey(minor, 0, 'major-pentatonic')
    expect(five.notes.every(({ pitch }) => isInScale(five, pitch))).toBe(true)
  })

  it('have names', () => {
    expect([60, 69, 61].map(pitchName)).toEqual(['C4', 'A4', 'C#4'])
  })
})

describe('sound', () => {
  it('has the pitch of the note', () => {
    const { instrument } = preset('chip-bass').sound
    const [left] = renderNote({ ...instrument!, wobble: 0 }, 69, 1, RATE)
    let crossings = 0
    for (let i = RATE / 4; i < (RATE * 3) / 4; i++) if (left[i - 1]! < 0 && left[i]! >= 0) crossings++
    expect(crossings).toBeGreaterThanOrEqual(219)
    expect(crossings).toBeLessThanOrEqual(221)
  })

  it('of every preset is heard, ends in silence, and is never too loud', () => {
    for (const one of PRESETS) {
      const empty = createPattern(one, { bars: 1 })
      const rows = one.sound.drums ? one.sound.drums.map((_, i) => i) : [one.low, one.low + 7, one.low + 12]
      const pattern = rows.reduce((made, pitch, i) => putNote(made, note(i, pitch, 2)), empty)
      expect(validatePattern(pattern), one.id).toEqual([])
      const loud = peak(renderPattern(pattern, grid, RATE))
      expect(loud, one.id).toBeGreaterThan(0.1)
      expect(loud, one.id).toBeLessThanOrEqual(1)
      if (!one.sound.instrument) continue
      const [left] = renderNote(one.sound.instrument, one.low, 0.5, RATE)
      expect(Math.abs(left.at(-1)!), one.id).toBeLessThan(1e-3)
    }
  })

  it('is as long as its bars, and the same every time', () => {
    const odd = { bpm: 133, beatsPerBar: 3 }
    const pattern = putNote(createPattern(preset('bell'), { bars: 2 }), note(20, 72, 4))
    const [left] = renderPattern(pattern, odd, RATE)
    expect(left.length).toBe(Math.ceil(patternSeconds(pattern, odd) * RATE))
    expect(renderPattern(pattern, odd, RATE)[0]).toEqual(left)
  })

  it('that rings on past the end is at the start: a note sounds the same wherever it is in the loop', () => {
    const pattern = createPattern(preset('bell'), { bars: 1 })
    const [first] = renderPattern(putNote(pattern, note(0, 72, 2)), grid, RATE)
    const [last] = renderPattern(putNote(pattern, note(14, 72, 2)), grid, RATE)
    const shift = (14 / 16) * first.length
    let off = 0
    for (let i = 0; i < first.length; i++) off = Math.max(off, Math.abs(first[i]! - last[(i + shift) % first.length]!))
    // Not quite 0: the reverb has not died away completely after the rounds it gets.
    expect(off).toBeLessThan(2e-3)
  })
})

it('takes another preset, but no drums for an instrument', () => {
  const pattern = putNote(createPattern(preset('pluck')), note(0, 60))
  expect(withPreset(pattern, preset('bell'))).toMatchObject({ preset: 'bell', notes: pattern.notes })
  expect(() => withPreset(pattern, preset('drums'))).toThrow()
})

it('names what is wrong', () => {
  const good = createPattern(preset('pluck'))
  expect(validatePattern({ ...good, bars: 0, stepsPerBeat: 5, notes: [note(0, 200)] })).toHaveLength(3)
  expect(validatePattern({ ...good, instrument: { ...good.instrument!, cutoff: NaN } })).toHaveLength(1)
})

it('is saved with its sound', () => {
  const patterns = [putNote(createPattern(preset('pluck')), note(0, 60)), putNote(createPattern(preset('drums')), note(3, 1))]
  const project = { assets: patterns.map((pattern, i) => ({ id: `${i}`, file: `${i}.ogg`, pattern })), cues: [] }
  expect(parseProject(serializeProject(project)).assets).toEqual(project.assets)
  const text = serializeProject(project)
  expect(() => parseProject(text.replace('"minor-pentatonic"', '"nice"'))).toThrow(/scale/)
  expect(() => parseProject(text.replace('"step": 0', '"step": -1'))).toThrow(/note/)
})

describe('chords', () => {
  const empty = createPattern(preset('pad'), { scale: 'minor-pentatonic' })
  const chords = startChords(48)
  const full = fillChords(empty, chords, progressionsFor('minor-pentatonic')[0]!, 'triad', 16, grid)
  const at = (pattern: Pattern, step: number) => pattern.notes.filter((one) => one.step === step).map(({ pitch }) => pitch)

  it('are those of the key', () => {
    const names = (root: number, scale: Pattern['scale'], kind: 'triad' | 'seventh') =>
      Array.from({ length: 7 }, (_, degree) => chordName({ root, scale }, { degree, kind }))
    expect(names(9, 'minor-pentatonic', 'triad')).toEqual(['Am', 'Bdim', 'C', 'Dm', 'Em', 'F', 'G'])
    expect(names(0, 'major', 'seventh')).toEqual(['Cmaj7', 'Dm7', 'Em7', 'Fmaj7', 'G7', 'Am7', 'Bm7b5'])
  })

  it('fill the loop, with voices that move little', () => {
    expect(full.chords!.placed.map((chord) => chordName(full, chord))).toEqual(['Am', 'F', 'C', 'G'])
    expect(validatePattern(full)).toEqual([])
    for (let bar = 1; bar < 4; bar++) {
      const [before, after] = [at(full, (bar - 1) * 16), at(full, bar * 16)]
      expect(after).toHaveLength(3)
      after.forEach((pitch, i) => expect(Math.abs(pitch - before[i]!)).toBeLessThanOrEqual(4))
    }
  })

  it('take the place of each other, but not of notes by hand', () => {
    const byHand = putNote(full, note(18, 80))
    const next = setChord(byHand, byHand.chords!, { step: 16, length: 16 }, { degree: 3, kind: 'triad' })
    expect(chordName(next, chordAt(next, 20)!)).toBe('Dm')
    expect(at(next, 16).map((pitch) => pitch % 12).sort()).toEqual([2, 5, 9])
    expect(at(next, 18)).toEqual([80])
    const none = setChord(next, next.chords!, { step: 16, length: 16 }, null)
    expect([at(none, 16), at(none, 18), chordAt(none, 16)]).toEqual([[], [80], undefined])
  })

  it('follow the key, the length and the steps', () => {
    const major = setKey(full, 0, 'major')
    expect(major.chords!.placed.map((chord) => chordName(major, chord))).toEqual(['C', 'Am', 'Em', 'Bdim'])
    expect(at(major, 0).map((pitch) => pitch % 12).sort()).toEqual([0, 4, 7])
    const long = setBars(full, 8, grid)
    expect(long.chords!.placed).toHaveLength(8)
    expect(setStepsPerBeat(full, 2).chords!.placed.map(({ step, length }) => [step, length])).toEqual([[0, 8], [8, 8], [16, 8], [24, 8]])
    for (const pattern of [major, long, setStepsPerBeat(full, 2)]) expect(validatePattern(pattern)).toEqual([])
  })

  it('can be played in several ways', () => {
    for (const [style, count] of [['held', 3], ['beats', 12], ['up', 8], ['up-down', 8]] as const) {
      const pattern = writeChords(full, { style })
      expect(pattern.notes.filter(({ step }) => step < 16), style).toHaveLength(count)
      expect(validatePattern(pattern)).toEqual([])
    }
  })

  it('are saved', () => {
    const project = { assets: [{ id: 'a', file: 'a.ogg', pattern: full }], cues: [] }
    expect(parseProject(serializeProject(project)).assets).toEqual(project.assets)
  })
})

describe('a tone from a sound', () => {
  const crossings = (sound: Float32Array) => {
    let count = 0
    for (let i = RATE / 4 + 1; i <= (RATE * 3) / 4; i++) if (sound[i - 1]! < 0 && sound[i]! >= 0) count++
    return count * 2
  }
  // 213 Hz, of which 48000 samples per second are no whole number.
  const hum = Float32Array.from({ length: RATE }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 213 * i) / RATE))
  let seed = 1
  const noise = Float32Array.from({ length: RATE }, () => (seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5)
  const { instrument } = preset('chip-bass').sound

  it('has the pitch of the note, whatever pitch it was cut from', () => {
    const tone = cutTone(hum, RATE, { start: 0.4, seconds: 0.02, fit: true }, 'hum')
    expect(tone.cycles).toBe(4)
    for (const [pitch, frequency] of [[69, 440], [57, 220]] as const) {
      const [left] = renderNote({ ...instrument!, wave: 'own', tone }, pitch, 1, RATE)
      expect(Math.abs(crossings(left) - frequency)).toBeLessThanOrEqual(2)
    }
  })

  it('repeats without a jump, also from noise', () => {
    const tone = cutTone(hum, RATE, { start: 0, seconds: 0.013, fit: false }, 'hum')
    const wave = toneWave(tone)!
    expect(tone.cycles).toBe(1)
    expect(Math.abs(wave[0]! - wave.at(-1)!)).toBeLessThan(0.05)
    expect(cutTone(noise, RATE, { start: 0.99, seconds: 0.03, fit: true }, 'noise').cycles).toBe(1)
  })

  it('is saved, and refused when damaged', () => {
    const tone = cutTone(hum, RATE, { start: 0.4, seconds: 0.02, fit: true }, 'hum')
    const pattern = putNote(createPattern(preset('pluck')), note(0, 60))
    const own = { ...pattern, instrument: { ...pattern.instrument!, wave: 'own' as const, tone } }
    const project = { assets: [{ id: 'a', file: 'a.ogg', pattern: own }], cues: [] }
    expect(parseProject(serializeProject(project)).assets).toEqual(project.assets)
    expect(withPreset(own, preset('bell')).instrument!.tone).toBe(tone)
    expect(validatePattern({ ...pattern, instrument: { ...pattern.instrument!, wave: 'own' } })).toHaveLength(1)
    expect(validatePattern({ ...own, instrument: { ...own.instrument, tone: { ...tone, data: 'x' } } })).toHaveLength(1)
  })

  it('survives silence and sounds shorter than itself', () => {
    for (const samples of [new Float32Array(RATE), new Float32Array(10).fill(0.5)]) {
      const wave = toneWave(cutTone(samples, RATE, { start: 0.5, seconds: 0.03, fit: true }, 'none'))!
      expect(wave.every(Number.isFinite)).toBe(true)
    }
  })
})
