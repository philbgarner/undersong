import { describe, expect, it } from 'vitest'
import { tailRing } from '../effects/tail.ts'
import type { Stereo } from '../effects/effects.ts'
import { parseProject, serializeProject } from '../model/project.ts'
import {
  chordAt, chordName, cutTone, fillChords, progressionsFor, setChord, startChords, toneWave, writeChords,
  createPattern, isInScale, noteAt, patternSeconds, pitchName, PRESETS, putNote, removeNote, renderNote, renderPattern, setBars, setKey,
  NOTE_EFFECT_KINDS, NOTE_EFFECTS, renderPatternNote, setNoteEffect, setStepsPerBeat, validatePattern, withPreset, type Note, type NoteEffect,
  changeInstrument, type NoteEffectKind, type Pattern, renderRounds, renderWithTail, resetEffects, resetInstrument, setDrumSend, wavFile, hasSend, withOwnSends, setDrumMuted, soloDrums, drumLevels,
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

describe('going back to the preset', () => {
  const kit = putNote(createPattern(preset('drums')), note(0, 1))
  const plain = putNote(createPattern(preset('pluck')), note(0, 60))

  it('resets an instrument, and keeps its notes, its effects and its own tone', () => {
    const tone = { name: 'x', cycles: 1, data: '' }
    const echo = { ...plain.echo, amount: 0.9 }
    const changed = { ...changeInstrument(plain, { cutoff: 99, wave: 'own', tone }), echo }
    expect(resetInstrument(changed)).toEqual({ ...plain, echo, instrument: { ...plain.instrument, tone } })
  })

  it('resets the sound of one drum or of all', () => {
    const changed = changeInstrument(changeInstrument(kit, { decay: 1 }, 0), { decay: 1 }, 2)
    expect(resetInstrument(changed, 0)).toEqual(changeInstrument(kit, { decay: 1 }, 2))
    expect(resetInstrument(changed)).toEqual(kit)
  })

  it('resets the effects, of one drum only its amounts', () => {
    const sent = setDrumSend(setDrumSend(kit, 0, { echo: 1 }), 2, { reverb: 1 })
    const changed = { ...sent, echo: { ...sent.echo, repeat: 0.1 }, reverb: { ...sent.reverb, seconds: 5 } }
    expect(resetEffects(changed, 0)).toEqual(setDrumSend(changed, 0, { echo: 0 }))
    expect(resetEffects(changed)).toEqual(kit)
    expect(resetEffects({ ...plain, reverb: { ...plain.reverb, amount: 1 } })).toEqual(plain)
  })

  it('gives the same pattern when there is nothing to reset', () => {
    for (const pattern of [kit, plain, parseProject(serializeProject({ assets: [{ id: 'a', file: 'a.ogg', pattern: kit }], cues: [] })).assets[0]!.pattern!]) {
      expect(resetInstrument(pattern)).toBe(pattern)
      expect(resetEffects(pattern)).toBe(pattern)
    }
    expect(resetInstrument(changeInstrument(kit, { decay: 1 }, 0), 1)).toEqual(changeInstrument(kit, { decay: 1 }, 0))
    expect(resetEffects(kit, 1)).toBe(kit)
    const unknown = { ...changeInstrument(plain, { decay: 1 }), preset: 'gone' }
    expect(resetInstrument(unknown)).toBe(unknown)
    expect(resetEffects(unknown)).toBe(unknown)
  })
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

describe('the effects of notes', () => {
  // A plain sine, held at one volume.
  const plain = { ...preset('pluck').sound.instrument!, wave: 'sine' as const, second: 0, noise: 0, metal: 0, attack: 0.001, sustain: 1, release: 0.02, cutoff: 18_000, sweep: 0, drop: 0, wobble: 0, resonance: 0 }
  const empty: Pattern = { ...createPattern(preset('pluck')), bars: 1, scale: 'minor', instrument: plain }
  const kit = createPattern(PRESETS.find(({ sound }) => sound.drums)!, { bars: 1 })
  const sound = (effect: NoteEffect | null, before: Note[] = [], length = 8) => {
    const pattern = setNoteEffect([...before, note(4, 69, length)].reduce(putNote, empty), 4, 69, effect)
    return renderPatternNote(pattern, pattern.notes.find(({ step }) => step === 4)!, grid, RATE)[0]
  }
  /** The pitch between two times, in hertz. */
  const pitchIn = (side: Float32Array, from: number, to: number) => {
    const ups: number[] = []
    for (let i = Math.round(from * RATE); i < to * RATE; i++) {
      const [a, b] = [side[i - 1]!, side[i]!]
      if (a < 0 && b >= 0) ups.push(i - b / (b - a))
    }
    return ((ups.length - 1) * RATE) / (ups.at(-1)! - ups[0]!)
  }
  const loud = (side: Float32Array, from: number, to: number) => Math.max(...side.subarray(from * RATE, to * RATE).map(Math.abs))

  it('slide: comes from the note before, the nearest of a chord, or the last of the loop', () => {
    const slide = { kind: 'slide', amount: 0.5 } as const
    const from = (before: Note[]) => pitchIn(sound(slide, before), 0.002, 0.03)
    expect(from([note(0, 57)])).toBeLessThan(240)
    expect(from([note(0, 57), note(0, 67)])).toBeGreaterThan(385)
    expect(from([note(14, 81)])).toBeGreaterThan(800)
    expect(from([])).toBeCloseTo(440, -1)
    expect(pitchIn(sound(slide, [note(0, 57)]), 0.6, 0.9)).toBeCloseTo(440, 0)
  })

  it('arpeggio: plays the chord on that note in the key', () => {
    const side = sound({ kind: 'arpeggio', amount: 4 })
    const heard = [0, 1, 2].map((i) => Math.round(69 + 12 * Math.log2(pitchIn(side, i / 4 + 0.02, (i + 1) / 4 - 0.02) / 440)))
    expect(heard).toEqual([69, 72, 76])
  })

  it('vibrato: goes above and below the note', () => {
    const side = sound({ kind: 'vibrato', amount: 1 })
    expect(pitchIn(side, 0.03, 0.055)).toBeGreaterThan(455)
    expect(pitchIn(side, 0.11, 0.14)).toBeLessThan(425)
  })

  it('retrigger: begins again in time, also as a roll on a drum', () => {
    const { instrument } = empty
    const plucked = { ...empty, instrument: { ...instrument!, sustain: 0, decay: 0.05 } }
    const one = { ...note(0, 69, 4), effect: { kind: 'retrigger', amount: 4 } as const }
    const [side] = renderPatternNote(putNote(plucked, one), one, grid, RATE)
    for (const at of [0, 0.125, 0.25, 0.375]) {
      expect(loud(side, at, at + 0.02)).toBeGreaterThan(0.2)
      expect(loud(side, at + 0.1, at + 0.12)).toBeLessThan(0.01)
    }
    const hit: Note = { ...note(0, 0), effect: { kind: 'retrigger', amount: 8 } }
    const drums: Pattern = { ...kit, notes: [hit] }
    const { effect, ...single } = hit
    const [rolled, once] = [hit, single].map((each) => renderPatternNote(drums, each, grid, RATE)[0])
    expect(effect).toBeDefined()
    expect(rolled!.length - once!.length).toBe(Math.round(0.0625 * RATE))
  })

  it('fades, a cut and a delay change when it is heard', () => {
    const fadeIn = sound({ kind: 'fade-in', amount: 1 })
    expect(loud(fadeIn, 0, 0.1)).toBeLessThan(loud(fadeIn, 0.8, 0.9) / 10)
    const fadeOut = sound({ kind: 'fade-out', amount: 0.5 })
    expect(loud(fadeOut, 0.4, 0.5)).toBeGreaterThan(loud(fadeOut, 0.85, 0.95) * 5)
    expect(sound({ kind: 'cut', amount: 0.25 })).toHaveLength(0.25 * RATE)
    const late = sound({ kind: 'delay', amount: 0.2 })
    expect(loud(late, 0, 0.099)).toBe(0)
    expect(loud(late, 0.1, 0.15)).toBeGreaterThan(0.2)
    expect(late.length).toBeCloseTo(sound(null).length, -1)
  })

  it('make a loop without clicks, at both ends of their range, however short the note', () => {
    for (const kind of NOTE_EFFECT_KINDS) {
      for (const amount of [NOTE_EFFECTS[kind].min, NOTE_EFFECTS[kind].max]) {
        for (const length of [1, 12]) {
          const pattern = setNoteEffect([note(0, 57), note(4, 69, length)].reduce(putNote, empty), 4, 69, { kind, amount })
          expect(validatePattern(pattern)).toEqual([])
          const [side] = renderPattern(pattern, grid, RATE)
          expect(side.every(Number.isFinite)).toBe(true)
          const step = side.reduce((most, value, i) => Math.max(most, Math.abs(value - side.at(i - 1)!)), 0)
          expect(step, `${kind} ${amount} ${length}`).toBeLessThan(0.1)
        }
      }
    }
  })

  it('stay with their notes: in another key, on another grid, in more bars, and in chords', () => {
    const effect = { kind: 'cut', amount: 0.5 } as const
    const pattern = setNoteEffect(putNote(empty, note(4, 69, 4)), 4, 69, effect)
    const kept = (one: Pattern) => one.notes.filter((each) => each.effect).map(({ step, pitch }) => [step, pitch])
    expect(kept(setKey(pattern, 11, 'major'))).toEqual([[4, 71]])
    expect(kept(setStepsPerBeat(pattern, 8))).toEqual([[8, 69]])
    expect(kept(setBars(pattern, 2, grid))).toEqual([[4, 69], [20, 69]])
    expect(setNoteEffect(pattern, 4, 69, null).notes).toEqual([note(4, 69, 4)])
    const chord = setChord(empty, startChords(57), { step: 0, length: 16 }, { degree: 0, kind: 'triad' })
    const top = chord.notes.at(-1)!
    const moved = setKey(setNoteEffect(chord, 0, top.pitch, effect), 11, 'minor')
    expect(kept(moved)).toEqual([[0, moved.notes.at(-1)!.pitch]])
  })

  it('are refused when they are out of range, unknown, or not for drums', () => {
    const problems = (effect: NoteEffect, base = empty) => validatePattern({ ...base, notes: [{ ...note(0, 1), effect }] })
    expect(problems({ kind: 'slide', amount: 9 })).toHaveLength(1)
    expect(problems({ kind: 'slide', amount: NaN })).toHaveLength(1)
    expect(problems({ kind: 'retrigger', amount: 2.5 })).toHaveLength(1)
    expect(problems({ kind: 'toString' as NoteEffectKind, amount: 1 })).toHaveLength(1)
    expect(problems({ kind: 'arpeggio', amount: 16 }, kit)).toHaveLength(1)
    expect(problems({ kind: 'cut', amount: 0.5 }, kit)).toEqual([])
  })

  it('are saved', () => {
    const pattern = setNoteEffect(putNote(empty, note(4, 69, 4)), 4, 69, { kind: 'slide', amount: 0.3 })
    const project = parseProject(serializeProject({ assets: [{ id: 'a', file: 'a.ogg', pattern }], cues: [] }))
    expect(project.assets[0]!.pattern!.notes).toEqual(pattern.notes)
  })
})

describe('the first time around', () => {
  const RATE = 8000
  const at = { bpm: 120, beatsPerBar: 4 }
  const loud = (side: Float32Array, from: number, to: number) => side.subarray(from, to).reduce((most, one) => Math.max(most, Math.abs(one)), 0)
  const bass = createPattern(PRESETS.find(({ id }) => id === 'bass'), { bars: 1 })

  it('has nothing in it from the end of the loop', () => {
    const { loop, first } = renderRounds(putNote(bass, { step: 15, length: 1, pitch: 45, volume: 1 }), at, RATE)
    expect(loud(loop[0], 0, 400)).toBeGreaterThan(0.1)
    expect(loud(first[0], 0, 400)).toBe(0)
    // From the note on, they are the same.
    expect(loud(first[0].map((one, i) => one - loop[0][i]!), 15000, 16000)).toBeLessThan(1e-6)
  })

  it('is in a file with what rings on after it, which makes the loop again', () => {
    const quiet = { ...bass, instrument: { ...bass.instrument!, volume: 0.1 }, echo: { amount: 0.5, beats: 1, repeat: 0.5 }, reverb: { amount: 0.5, seconds: 1, size: 1, highCut: 4500 } }
    const pattern = putNote(quiet, { step: 14, length: 2, pitch: 45, volume: 1 })
    const { loop, first } = renderRounds(pattern, at, RATE)
    const file = renderWithTail(pattern, at, RATE)
    expect(file[0].length).toBeGreaterThan(20000)
    const ring = tailRing(file, 16000)!
    for (const side of [0, 1] as const) {
      expect(loud(first[side].map((one, i) => one - file[side][i]!), 0, 16000)).toBeLessThan(1e-6)
      expect(loud(loop[side].map((one, i) => one - file[side][i]! - ring[side]![i]!), 0, 16000)).toBeLessThan(2e-3)
    }
  })

  it('has no echo or reverb yet either', () => {
    const wet = { ...bass, echo: { amount: 1, beats: 1, repeat: 0.5 }, reverb: { amount: 1, seconds: 2, size: 1, highCut: 4500 } }
    const { loop, first } = renderRounds(putNote(wet, { step: 12, length: 1, pitch: 45, volume: 1 }), at, RATE)
    expect(loud(loop[0], 0, 8000)).toBeGreaterThan(0.05)
    expect(loud(first[0], 0, 8000)).toBe(0)
  })

  it('sends only as much of a drum into the effects as it says', () => {
    const kit = createPattern(PRESETS.find(({ id }) => id === 'drums'), { bars: 1, reverb: { amount: 1, seconds: 2, size: 1, highCut: 4500 } })
    const hit = putNote(setDrumSend(kit, 2, { reverb: 1 }), { step: 0, length: 1, pitch: 2, volume: 1 })
    const tail = (pattern: Pattern) => loud(renderPattern(pattern, at, RATE)[0], 4000, 8000)
    expect(tail(hit)).toBeGreaterThan(0.005)
    expect(tail(setDrumSend(hit, 2, { reverb: 0 }))).toBeLessThan(1e-6)
    expect(tail(setDrumSend(hit, 1, { reverb: 0 }))).toBeCloseTo(tail(hit), 6)
  })

  it('sounds the same when the drums of an older kit get amounts of their own', () => {
    const preset = PRESETS.find(({ id }) => id === 'drums')!
    const old = createPattern(preset, {
      bars: 1, echo: { amount: 0.3, beats: 0.5, repeat: 0.4 }, reverb: { amount: 0.5, seconds: 1, size: 1, highCut: 4500 },
      drums: preset.sound.drums!.map((drum, i) => ({ ...drum, echo: 1, reverb: i === 1 ? 0.4 : 1 })),
    })
    const kit = [0, 1, 3].reduce((all, pitch, i) => putNote(all, { step: i * 4, length: 1, pitch, volume: 0.6 }), old)
    const own = withOwnSends(kit)
    expect([own.echo.amount, own.reverb.amount, own.drums![1]!.reverb]).toEqual([1, 1, 0.2])
    expect(validatePattern(own)).toEqual([])
    const [before, after] = [renderPattern(kit, at, RATE)[0], renderPattern(own, at, RATE)[0]]
    expect(before.reduce((most, value, i) => Math.max(most, Math.abs(value - after[i]!)), 0)).toBeLessThan(1e-5)
  })

  it('can put reverb on one drum of a kit without any, and leaves the others dry', () => {
    for (const amount of [0, 1]) {
      const kit = createPattern(PRESETS.find(({ id }) => id === 'chip-drums'), { bars: 1, reverb: { amount, seconds: 2, size: 1, highCut: 4500 } })
      const tail = (pattern: Pattern, pitch: number) => loud(renderPattern(putNote(pattern, { step: 0, length: 1, pitch, volume: 1 }), at, RATE)[0], 4000, 8000)
      const wet = setDrumSend(kit, 1, { reverb: 1 })
      expect([hasSend(kit, 'reverb'), hasSend(wet, 'reverb')]).toEqual([false, true])
      expect(tail(wet, 1)).toBeGreaterThan(0.005)
      expect(tail(wet, 0)).toBeCloseTo(tail(kit, 0), 6)
    }
  })
})

it('writes WAV with 16 or 24 bits', async () => {
  for (const [bits, value] of [[16, 16384], [24, 4194304]] as const) {
    const file = wavFile([new Float32Array([0.5, -1])], 48000, bits)
    const view = new DataView(await file.arrayBuffer())
    expect([view.byteLength, view.getUint16(34, true), view.getUint32(28, true)]).toEqual([44 + (bits / 8) * 2, bits, (48000 * bits) / 8])
    const read = (at: number) => (bits === 16 ? view.getInt16(at, true) : (view.getInt16(at + 1, true) << 8) | view.getUint8(at))
    expect(Math.abs(read(44) - value)).toBeLessThanOrEqual(1)
    expect(read(44 + bits / 8)).toBe(-(2 ** (bits - 1) - 1))
  }
})

describe('noise and waves', () => {
  const RATE = 8000
  const at = { bpm: 120, beatsPerBar: 4 }
  const base = { ...PRESETS.find(({ id }) => id === 'chip-drums')!.sound.drums![1]!.instrument, waves: 1, noise: 0.5, decay: 0.05, noiseDecay: 0.05 }
  const play = (change: Partial<typeof base>, held = 0.3) => renderNote({ ...base, ...change }, 60, held, RATE)[0]

  it('are layers: one leaves the other as it is', () => {
    const [both, waves, noise] = [play({}), play({ noise: 0 }), play({ waves: 0 })]
    expect(Math.max(...noise.map(Math.abs))).toBeGreaterThan(0.1)
    both.forEach((value, i) => expect(value).toBeCloseTo((waves[i] ?? 0) + noise[i]!, 5))
  })

  it('come and go by themselves', () => {
    const late = (side: Float32Array) => Math.max(...side.slice(1600, 2400).map(Math.abs))
    expect(late(play({ noiseDecay: 2, waves: 0 }))).toBeGreaterThan(0.05)
    expect(late(play({ noiseDecay: 2, noise: 0 }))).toBeLessThan(0.001)
    expect(late(play({ decay: 2, waves: 0 }))).toBeLessThan(0.001)
    // The one that rings on longer says how long it is.
    expect(play({ noiseRelease: 1 }).length).toBe(Math.ceil(1.3 * RATE))
  })

  it('a muted drum is silent, and a solo leaves only that one', () => {
    const empty = createPattern(PRESETS.find(({ id }) => id === 'chip-drums'), { bars: 1 })
    const kit = putNote(putNote(empty, { step: 0, length: 1, pitch: 0, volume: 1 }), { step: 8, length: 1, pitch: 1, volume: 1 })
    const heard = (pattern: Pattern) => {
      const [side] = renderPattern(pattern, at, RATE)
      return [0, 8000].map((from) => side.slice(from, from + 2000).some((value) => Math.abs(value) > 0.01))
    }
    expect(heard(kit)).toEqual([true, true])
    expect(heard(setDrumMuted(kit, 0, true))).toEqual([false, true])
    expect(heard(soloDrums(setDrumMuted(kit, 0, true), new Set([0])))).toEqual([true, false])
    expect(setDrumMuted(setDrumMuted(kit, 0, true), 0, false)).toEqual(kit)
    expect(soloDrums(kit, new Set())).toBe(kit)
    const levels = drumLevels(kit, at, RATE)
    expect(levels).toHaveLength(kit.drums!.length)
    expect([levels[0]![0]! > 0.1, levels[0]![60]! < 0.01, levels[1]![0]! < 0.01, levels[1]![60]! > 0.05]).toEqual([true, true, true, true])
  })
})
