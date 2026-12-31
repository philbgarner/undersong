import { describe, expect, it } from 'vitest'
import {
  chordName, copySelected, createPattern, moveNotes, notesInBox, pasteNotes, PRESETS, putNote, removeNotes, resizeNotes, SCALES, setChord, startChords, validatePattern,
  type Note, type Pattern, type ScaleId,
} from './index.ts'

const grid = { beatsPerBar: 4 }
const preset = (id: string) => PRESETS.find((one) => one.id === id)!
const note = (step: number, pitch: number, length = 2): Note => ({ step, pitch, length, volume: 1 })
/** One bar of A minor: A, C and E one after the other. */
const tune: Pattern = [note(0, 69), note(4, 72), note(8, 76)].reduce(putNote, createPattern(preset('pluck'), { bars: 1, scale: 'minor' }))
const places = ({ notes }: Pattern) => notes.map(({ step, pitch, length }) => [step, pitch, length])
const first = [{ step: 0, pitch: 69 }, { step: 4, pitch: 72 }]

describe('chosen notes', () => {
  it('are found in a box, also when they began before it', () => {
    expect(notesInBox(tune, 1, 5, [69, 72, 76])).toEqual(first)
    expect(notesInBox(tune, 0, 16, [76])).toEqual([{ step: 8, pitch: 76 }])
  })

  it('move together, by the scale or by semitones, and tell where they are', () => {
    const up = moveNotes(tune, first, { steps: 1, up: 1 }, grid)
    expect(places(up.pattern)).toEqual([[1, 71, 2], [5, 74, 2], [8, 76, 2]])
    expect(up.spots).toEqual([{ step: 1, pitch: 71 }, { step: 5, pitch: 74 }])
    expect(places(moveNotes(tune, first, { steps: 0, up: 1, exact: true }, grid).pattern)).toEqual([[0, 70, 2], [4, 73, 2], [8, 76, 2]])
  })

  it('stop at the edges with their shape kept', () => {
    expect(places(moveNotes(tune, first, { steps: 99, up: 0 }, grid).pattern)).toEqual([[8, 76, 2], [10, 69, 2], [14, 72, 2]])
    const high = moveNotes(tune, first, { steps: 0, up: 99, exact: true }, grid)
    expect(high.spots.map(({ pitch }) => pitch)).toEqual([124, 127])
    expect(validatePattern(high.pattern)).toEqual([])
  })

  it('take the place of others, which make room', () => {
    const moved = moveNotes(tune, [{ step: 0, pitch: 69 }], { steps: 5, up: 3, exact: true }, grid)
    expect(places(moved.pattern)).toEqual([[4, 72, 1], [5, 72, 2], [8, 76, 2]])
  })

  it('get longer and shorter, are copied and taken out', () => {
    expect(places(resizeNotes(tune, first, 1, grid).pattern)).toEqual([[0, 69, 3], [4, 72, 3], [8, 76, 2]])
    expect(places(resizeNotes(tune, first, -9, grid).pattern)).toEqual([[0, 69, 1], [4, 72, 1], [8, 76, 2]])
    expect(places(removeNotes(tune, first))).toEqual([[8, 76, 2]])
    const clip = copySelected(tune, first)!
    expect(clip.steps).toBe(6)
    expect(places(pasteNotes(tune, clip, { step: 10, up: 0 }, grid)).slice(3)).toEqual([[10, 69, 2], [14, 72, 2]])
    expect(copySelected(tune, [])).toBeNull()
  })

  it('go from drum to drum in a kit', () => {
    const kit = putNote(createPattern(preset('drums'), { bars: 1 }), note(0, 0, 1))
    expect(places(moveNotes(kit, [{ step: 0, pitch: 0 }], { steps: 2, up: 2 }, grid).pattern)).toEqual([[2, 2, 1]])
    expect(places(moveNotes(kit, [{ step: 0, pitch: 0 }], { steps: 0, up: 50 }, grid).pattern)).toEqual([[0, kit.drums!.length - 1, 1]])
  })

  it('leave their chord when they are moved', () => {
    const chord = setChord({ ...tune, notes: [] }, startChords(57), { step: 0, length: 4 }, { degree: 0, kind: 'triad' })
    const [lowest] = chord.notes
    const { pattern } = moveNotes(chord, [lowest!], { steps: 0, up: 1 }, grid)
    expect(pattern.notes.filter((one) => one.chord)).toHaveLength(2)
  })
})

it('has a chord on every step of every scale', () => {
  for (const scale of Object.keys(SCALES) as ScaleId[]) {
    const pattern = { ...tune, scale }
    for (let degree = 0; degree < 7; degree++) {
      expect(validatePattern(setChord(pattern, startChords(57), { step: 0, length: 4 }, { degree, kind: 'seventh' })), scale).toEqual([])
    }
  }
  expect(chordName({ root: 0, scale: 'whole-tone' }, { degree: 0, kind: 'triad' })).toBe('Caug')
  expect(chordName({ root: 0, scale: 'lydian' }, { degree: 1, kind: 'triad' })).toBe('D')
  expect(chordName({ root: 9, scale: 'blues' }, { degree: 3, kind: 'triad' })).toBe('Dm')
})
