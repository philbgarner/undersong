import { describe, expect, it } from 'vitest'
import {
  copyNotes, createPattern, pasteNotes, placeClip, PRESETS, putNote, setChord, startChords, stepsBetween, validatePattern, type Note, type Pattern,
} from './index.ts'

const grid = { beatsPerBar: 4 }
const note = (step: number, pitch: number, length = 1): Note => ({ step, pitch, length, volume: 1 })
const empty: Pattern = { ...createPattern(PRESETS.find(({ sound }) => sound.instrument)), bars: 2, scale: 'minor' }
const of = (notes: Note[], base = empty) => notes.reduce(putNote, base)
const steps = ({ notes }: { notes: readonly Note[] }) => notes.map(({ step, pitch, length }) => [step, pitch, length])

describe('copy and paste', () => {
  it('takes what begins in the part, cut at its end', () => {
    const pattern = of([note(0, 69, 6), note(4, 72, 2), note(7, 76, 4), note(8, 69)])
    expect(steps(copyNotes(pattern, 4, 8))).toEqual([[0, 72, 2], [3, 76, 1]])
  })

  it('adds to what is there, with effects and volumes', () => {
    const pattern = of([{ ...note(0, 69), volume: 0.5, effect: { kind: 'cut', amount: 0.5 } }, note(16, 69, 4), note(18, 60)])
    const next = pasteNotes(pattern, copyNotes(pattern, 0, 4), { step: 18, up: 0 }, grid)
    expect(steps(next)).toEqual([[0, 69, 1], [16, 69, 2], [18, 60, 1], [18, 69, 1]])
    expect(next.notes.at(-1)).toMatchObject({ volume: 0.5, effect: { kind: 'cut' } })
  })

  it('moves back to fit in the loop', () => {
    const clip = copyNotes(of([note(0, 69), note(7, 69)]), 0, 8)
    expect(placeClip(empty, clip, { step: 30, up: 0 }, grid)).toMatchObject({ from: 24, to: 32 })
    expect(placeClip(empty, clip, { step: -3, up: 0 }, grid)).toMatchObject({ from: 0, to: 8 })
    // Into a loop that is shorter than the clip.
    const short = pasteNotes({ ...empty, bars: 1 }, copyNotes(of([note(0, 69), note(20, 69)]), 0, 32), { step: 5, up: 0 }, grid)
    expect(steps(short)).toEqual([[0, 69, 1]])
  })

  it('goes up and down in the scale, or by semitones', () => {
    const clip = copyNotes(of([note(0, 69), note(1, 71), note(2, 72)]), 0, 4)
    const at = (up: number, exact = false, base = empty) => placeClip(base, clip, { step: 0, up, exact }, grid).notes.map(({ pitch }) => pitch)
    expect(at(1)).toEqual([71, 72, 74])
    expect(at(-1)).toEqual([67, 69, 71])
    expect(at(-7)).toEqual([57, 59, 60])
    expect(at(1, true)).toEqual([70, 72, 73])
    // Outside a scale of five notes: kept by octaves, else moved into it.
    expect(at(5, false, { ...empty, scale: 'minor-pentatonic' })).toEqual([81, 83, 84])
    expect(at(1, false, { ...empty, scale: 'minor-pentatonic' })).toEqual([72, 72, 74])
    for (const up of [-9, -1, 0, 3, 12]) expect(stepsBetween(empty, 69, at(up)[0]!)).toBe(up)
  })

  it('keeps chords as chords, and those in the way go', () => {
    const chords = startChords(57)
    const first = setChord(empty, chords, { step: 0, length: 16 }, { degree: 0, kind: 'triad' })
    const both = setChord(first, first.chords!, { step: 16, length: 16 }, { degree: 4, kind: 'triad' })
    const clip = copyNotes(both, 0, 16)
    const up = pasteNotes(both, clip, { step: 16, up: 2 }, grid)
    expect(up.chords!.placed.map(({ step, degree }) => [step, degree])).toEqual([[0, 0], [16, 2]])
    expect(up.notes.filter(({ step }) => step === 16).map(({ pitch }) => pitch % 12)).toEqual([0, 4, 7])
    expect(up.notes).toHaveLength(6)
    expect(validatePattern(up)).toEqual([])
    // A semitone higher the key has no such chord: they are plain notes, next to the chord that is there.
    const exact = pasteNotes(both, clip, { step: 16, up: 1, exact: true }, grid)
    expect(exact.chords).toEqual(both.chords)
    expect(exact.notes.filter(({ chord }) => !chord)).toHaveLength(3)
    // From the middle of a chord only its notes come along.
    expect(copyNotes(both, 0, 8).chords!.placed).toMatchObject([{ step: 0, length: 8 }])
    const arpeggio = { ...first, chords: { ...first.chords!, style: 'up' as const } }
    const later = copyNotes({ ...arpeggio, notes: first.notes.map((one, i) => ({ ...one, step: i * 4, length: 4 })) }, 4, 12)
    expect(later.chords).toBeUndefined()
    expect(later.notes.map(({ chord }) => chord)).toEqual([undefined, undefined])
  })

  it('goes into another loop: other steps, a first chord, drums only into drums', () => {
    const source = setChord(empty, startChords(57), { step: 0, length: 16 }, { degree: 0, kind: 'triad' })
    const clip = copyNotes(source, 0, 16)
    const coarse = pasteNotes({ ...empty, stepsPerBeat: 2 }, clip, { step: 8, up: 0 }, grid)
    expect(coarse.chords!.placed).toMatchObject([{ step: 8, length: 8 }])
    expect(validatePattern(coarse)).toEqual([])
    expect(pasteNotes({ ...empty, root: 0 }, clip, { step: 0, up: 0 }, grid).chords).toBeUndefined()
    const kit = createPattern(PRESETS.find(({ sound }) => sound.drums)!)
    expect(placeClip(kit, clip, { step: 0, up: 0 }, grid).notes).toEqual([])
    const hits = copyNotes(of([note(0, 1), note(2, 0)], kit), 0, 4)
    expect(steps(pasteNotes(kit, hits, { step: 4, up: 3 }, grid))).toEqual([[4, 1, 1], [6, 0, 1]])
  })
})
