// Copying a part of a loop to another place, or into another loop.
import type { Grid } from '../model/types.ts'
import { chordsOverlap, isInChord } from './chords.ts'
import { patternSteps, PITCH_MAX, putNote, SCALES } from './pattern.ts'
import type { Chords, Note, Pattern, PlacedChord, ScaleId } from './types.ts'

/** Some notes and chords, whose steps count from where the part began. */
export interface Clip {
  /** The length of the part, also where nothing sounds. */
  steps: number
  stepsPerBeat: number
  root: number
  scale: ScaleId
  /** Hits, which can only go into another drum kit. */
  isDrums: boolean
  notes: readonly Note[]
  chords?: Chords
}

/** Where a clip is to go. */
export interface ClipPlace {
  step: number
  /** How far up, or down when below 0. In steps of the scale, or in semitones with `exact`. Drums stay what they are. */
  up: number
  exact?: boolean
}

/** What begins from step `from` up to but not including `to`. What lasts longer is cut there. */
export function copyNotes(pattern: Pattern, from: number, to: number): Clip {
  const inside = <T extends { step: number; length: number }>(all: readonly T[]): T[] =>
    all.filter(({ step }) => step >= from && step < to).map((one) => ({ ...one, step: one.step - from, length: Math.min(one.length, to - one.step) }))
  const { stepsPerBeat, root, scale, drums, chords } = pattern
  const placed = inside(chords?.placed ?? [])
  // Without its chord, a note is one like any other.
  const notes = inside(pattern.notes).map((note) => (placed.some((chord) => isInChord(note, chord)) ? note : plain(note)))
  return { steps: to - from, stepsPerBeat, root, scale, isDrums: drums !== undefined, notes, ...(chords && placed.length > 0 ? { chords: { ...chords, placed } } : {}) }
}

/** Without its chord, a note is one like any other. */
export function plain(note: Note): Note {
  const copy = { ...note }
  delete copy.chord
  return copy
}

/** Counts the notes of a scale from the lowest there is. One outside the scale counts as the one below it. */
function scaleIndex({ root, scale }: Pick<Pattern, 'root' | 'scale'>, pitch: number): number {
  const steps = SCALES[scale]
  const above = pitch - root + 12
  return Math.floor(above / 12) * steps.length + steps.filter((step) => step <= above % 12).length - 1
}

/** How far apart two pitches are, as ClipPlace counts it. */
export const stepsBetween = (key: Pick<Pattern, 'root' | 'scale'>, from: number, to: number, exact = false): number =>
  exact ? to - from : scaleIndex(key, to) - scaleIndex(key, from)

export function movedPitch(key: Pick<Pattern, 'root' | 'scale'>, pitch: number, up: number, exact: boolean): number {
  if (exact) return pitch + up
  const steps = SCALES[key.scale]
  // By whole octaves everything keeps its shape, also what is outside the scale.
  if (up % steps.length === 0) return pitch + (up / steps.length) * 12
  const index = scaleIndex(key, pitch) + up
  const octave = Math.floor(index / steps.length)
  return key.root - 12 + octave * 12 + (steps[index - octave * steps.length] as number)
}

/**
 * The notes and chords of a clip as they would be in a pattern, there. It begins early enough to fit, if it can. Chords stay
 * chords as long as the key has them; else their notes become ordinary ones.
 */
export function placeClip(pattern: Pattern, clip: Clip, { step, up, exact = false }: ClipPlace, grid: Pick<Grid, 'beatsPerBar'>) {
  const total = patternSteps(pattern, grid)
  const factor = pattern.stepsPerBeat / clip.stepsPerBeat
  const steps = Math.min(total, Math.max(1, Math.round(clip.steps * factor)))
  const from = Math.max(0, Math.min(total - steps, step))
  const fit = <T extends { step: number; length: number }>(all: readonly T[], shortest: number): T[] =>
    all.flatMap((one) => {
      const first = Math.round(one.step * factor)
      const last = Math.min(steps, first + Math.max(shortest, Math.round((one.step + one.length) * factor) - first))
      return first < steps && last > first ? [{ ...one, step: from + first, length: last - first }] : []
    })
  const size = exact ? 12 : SCALES[pattern.scale].length
  const isOctaves = up % size === 0
  const isSameKey = clip.root === pattern.root && clip.scale === pattern.scale
  const placed: PlacedChord[] = clip.chords && !pattern.drums && isSameKey && (isOctaves || size === 7)
    ? fit(clip.chords.placed, 0).map((chord) => ({ ...chord, degree: isOctaves ? chord.degree : (((chord.degree + up) % 7) + 7) % 7 }))
    : []
  const highest = pattern.drums ? pattern.drums.length - 1 : PITCH_MAX
  const notes = clip.isDrums !== (pattern.drums !== undefined) ? [] : fit(clip.notes, 1)
    .map((note) => (clip.isDrums ? note : { ...note, pitch: movedPitch(pattern, note.pitch, up, exact) }))
    .filter(({ pitch }) => pitch >= 0 && pitch <= highest)
    .map((note) => (note.chord && !placed.some((chord) => isInChord(note, chord)) ? plain(note) : note))
  return { from, to: from + steps, notes, placed }
}

/** Adds a clip to what is there. A note makes room for one on the same pitch, and a chord for one at the same time. */
export function pasteNotes(pattern: Pattern, clip: Clip, place: ClipPlace, grid: Pick<Grid, 'beatsPerBar'>): Pattern {
  const { notes, placed } = placeClip(pattern, clip, place, grid)
  const old = pattern.chords ?? (clip.chords && { ...clip.chords, placed: [] })
  const gone = (old?.placed ?? []).filter((chord) => placed.some((other) => chordsOverlap(chord, other)))
  const base: Pattern = {
    ...pattern,
    notes: pattern.notes.filter((note) => !(note.chord && gone.some((chord) => isInChord(note, chord)))),
    ...(old && placed.length > 0
      ? { chords: { ...old, placed: [...old.placed.filter((chord) => !gone.includes(chord)), ...placed].sort((a, b) => a.step - b.step) } }
      : {}),
  }
  return notes.reduce(putNote, base)
}
