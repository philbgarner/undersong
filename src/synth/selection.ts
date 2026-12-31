// Changing some notes of a pattern at once. Which ones they are is told by where they begin.
import type { Grid } from '../model/types.ts'
import { movedPitch, plain, type Clip } from './clip.ts'
import { patternSteps, PITCH_MAX, putNote } from './pattern.ts'
import type { Note, Pattern } from './types.ts'

export type NoteSpot = Pick<Note, 'step' | 'pitch'>

const isAmong = (spots: readonly NoteSpot[]) => {
  const all = new Set(spots.map(({ step, pitch }) => `${step}/${pitch}`))
  return ({ step, pitch }: NoteSpot) => all.has(`${step}/${pitch}`)
}
const spotOf = ({ step, pitch }: Note): NoteSpot => ({ step, pitch })

/** The notes that sound somewhere from step `from` up to but not including `to`, on one of these pitches. */
export const notesInBox = ({ notes, drums }: Pattern, from: number, to: number, pitches: readonly number[]): NoteSpot[] =>
  notes.filter(({ step, length, pitch }) => step < to && step + (drums ? 1 : length) > from && pitches.includes(pitch)).map(spotOf)

export function removeNotes(pattern: Pattern, spots: readonly NoteSpot[]): Pattern {
  const isChosen = isAmong(spots)
  return { ...pattern, notes: pattern.notes.filter((note) => !isChosen(note)) }
}

/** For another place, or another loop. It begins at the first of the notes and ends with the last. */
export function copySelected(pattern: Pattern, spots: readonly NoteSpot[]): Clip | null {
  const notes = pattern.notes.filter(isAmong(spots))
  if (notes.length === 0) return null
  const { stepsPerBeat, root, scale, drums } = pattern
  const from = Math.min(...notes.map(({ step }) => step))
  const to = Math.max(...notes.map(({ step, length }) => step + length))
  return {
    steps: to - from, stepsPerBeat, root, scale, isDrums: drums !== undefined, notes: notes.map((note) => ({ ...plain(note), step: note.step - from })),
  }
}

/** Puts back changed notes among the others, which make room for them. */
function withNotes(pattern: Pattern, spots: readonly NoteSpot[], changed: readonly Note[]): { pattern: Pattern; spots: NoteSpot[] } {
  const made = changed.reduce(putNote, removeNotes(pattern, spots))
  return { pattern: made, spots: made.notes.filter(isAmong(changed)).map(spotOf) }
}

/**
 * Moves notes in time and pitch, all by the same: `up` in steps of the scale, or in semitones with `exact`. In a kit it goes from
 * drum to drum. They stop together where one of them would leave the loop. Also returns where they are then.
 */
export function moveNotes(
  pattern: Pattern, spots: readonly NoteSpot[], { steps, up, exact = false }: { steps: number; up: number; exact?: boolean }, grid: Pick<Grid, 'beatsPerBar'>,
): { pattern: Pattern; spots: NoteSpot[] } {
  const notes = pattern.notes.filter(isAmong(spots))
  if (notes.length === 0) return { pattern, spots: [] }
  const earliest = -Math.min(...notes.map(({ step }) => step))
  const latest = patternSteps(pattern, grid) - Math.max(...notes.map(({ step, length }) => step + length))
  const by = Math.max(earliest, Math.min(Math.max(0, latest), steps))
  const highest = pattern.drums ? pattern.drums.length - 1 : PITCH_MAX
  const at = (pitch: number, far: number) => (far === 0 ? pitch : movedPitch(pattern, pitch, far, exact || pattern.drums !== undefined))
  let far = up
  while (far !== 0 && notes.some(({ pitch }) => at(pitch, far) < 0 || at(pitch, far) > highest)) far -= Math.sign(far)
  if (by === 0 && far === 0) return { pattern, spots: notes.map(spotOf) }
  return withNotes(pattern, spots, notes.map((note) => ({ ...plain(note), step: note.step + by, pitch: at(note.pitch, far) })))
}

/** Makes notes longer or shorter, each by as many steps, but never shorter than one or past the end. */
export function resizeNotes(pattern: Pattern, spots: readonly NoteSpot[], by: number, grid: Pick<Grid, 'beatsPerBar'>): { pattern: Pattern; spots: NoteSpot[] } {
  const total = patternSteps(pattern, grid)
  const notes = pattern.notes.filter(isAmong(spots))
  return withNotes(pattern, spots, notes.map((note) => ({ ...note, length: Math.max(1, Math.min(total - note.step, note.length + by)) })))
}
