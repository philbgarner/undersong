// Chords in the key of a loop. They are written as ordinary notes, which can be edited like any other. A note that belongs to a
// chord says so, and goes when another chord takes its place; notes written by hand stay.
import type { Grid } from '../model/types.ts'
import { NOTE_NAMES, patternSteps, PITCH_MAX, SCALES } from './pattern.ts'
import type { Chord, ChordKind, ChordStyle, Chords, Note, Pattern, PlacedChord, ScaleId } from './types.ts'

export const CHORD_KINDS: readonly ChordKind[] = ['triad', 'seventh', 'sus2', 'sus4', 'fifth']
export const CHORD_STYLES: readonly ChordStyle[] = ['held', 'beats', 'up', 'up-down']

/** The steps of the scale each kind takes, counted from the chord's own. */
const TAKES: Readonly<Record<ChordKind, readonly number[]>> = {
  triad: [0, 2, 4], seventh: [0, 2, 4, 6], sus2: [0, 1, 4], sus4: [0, 3, 4], fifth: [0, 4],
}
/** Several notes together are louder than one. */
const CHORD_VOLUME = 0.7

/** The scales that leave too few notes for chords, with the one they are a part of, or nearest to. */
const FULLER: Partial<Record<ScaleId, ScaleId>> = { 'minor-pentatonic': 'minor', 'major-pentatonic': 'major', blues: 'minor' }
const chordScale = (scale: ScaleId) => SCALES[FULLER[scale] ?? scale]

/** How many chords there are to choose from, one on each step of the scale. */
export const chordCount = (scale: ScaleId) => chordScale(scale).length

type Key = Pick<Pattern, 'root' | 'scale'>

/** The semitones of a chord above its lowest note, and that note, from 0 for C. */
function shapeOf({ root, scale }: Key, { degree, kind }: Chord) {
  const steps = chordScale(scale)
  const above = (n: number) => (steps[n % steps.length] as number) + 12 * Math.floor(n / steps.length)
  return { base: (root + above(degree)) % 12, shape: TAKES[kind].map((take) => above(degree + take) - above(degree)) }
}

/** The two notes above one that make a chord with it in the key, in semitones. */
export function chordAbove({ root, scale }: Key, pitch: number): [number, number] {
  const steps = chordScale(scale)
  const degree = steps.indexOf((((pitch - root) % 12) + 12) % 12)
  // One outside the scale has no chord of its own.
  if (degree < 0) return [steps.includes(4) ? 4 : 3, 7]
  const [, third = 4, fifth = 7] = shapeOf({ root, scale }, { degree, kind: 'triad' }).shape
  return [third, fifth]
}

const ENDINGS: Readonly<Record<string, string>> = {
  '0,4,7': '', '0,3,7': 'm', '0,3,6': 'dim', '0,4,8': 'aug',
  '0,4,7,11': 'maj7', '0,4,7,10': '7', '0,3,7,10': 'm7', '0,3,6,10': 'm7b5', '0,3,6,9': 'dim7', '0,3,7,11': 'mM7', '0,4,8,11': 'M7#5',
  '0,2,7': 'sus2', '0,5,7': 'sus4', '0,7': '5',
}

/** Such as "Am" or "Fmaj7". */
export function chordName(key: Key, chord: Chord): string {
  const { base, shape } = shapeOf(key, chord)
  // What has no common name, such as one with a bent fifth, still says what kind it is.
  return `${NOTE_NAMES[base]}${ENDINGS[shape.join()] ?? (chord.kind === 'triad' ? '' : chord.kind === 'seventh' ? '7' : `${chord.kind === 'fifth' ? '5' : chord.kind}*`)}`
}

/**
 * The notes of a chord, near `center`. After another chord it is turned so that every voice moves as little as it can, which
 * is what makes a progression flow.
 */
export function chordPitches(key: Key, chord: Chord, center: number, before?: readonly number[]): number[] {
  const { base, shape } = shapeOf(key, chord)
  const choices: { pitches: number[]; cost: number }[] = []
  for (let turn = 0; turn < shape.length; turn++) {
    const turned = shape.map((_, i) => (shape[(i + turn) % shape.length] as number) + (i + turn >= shape.length ? 12 : 0))
    for (let octave = 0; octave <= 10; octave++) {
      const pitches = turned.map((semitones) => base + octave * 12 + semitones)
      const lowest = pitches[0] as number
      if (lowest < 0 || (pitches.at(-1) as number) > PITCH_MAX || Math.abs(lowest - center) > 9) continue
      const moved = before
        ? pitches.reduce((sum, pitch) => sum + Math.min(...before.map((old) => Math.abs(old - pitch))), 0) + Math.abs(lowest - center) / 4
        : // The first one has its own note at the bottom.
          Math.abs(lowest - center) + (turn === 0 ? 0 : 100)
      choices.push({ pitches, cost: moved })
    }
  }
  return choices.sort((a, b) => a.cost - b.cost)[0]?.pitches ?? shape.map((semitones) => Math.min(PITCH_MAX, base + 60 + semitones))
}

/** The chord that sounds at a step. */
export const chordAt = ({ chords }: Pattern, step: number): PlacedChord | undefined =>
  chords?.placed.find((chord) => step >= chord.step && step < chord.step + chord.length)

function notesOf(pattern: Pattern, { style }: Chords, { step, length }: PlacedChord, pitches: readonly number[]): Note[] {
  const note = (at: number, long: number, pitch: number): Note => ({ step: step + at, length: long, pitch, volume: CHORD_VOLUME, chord: true })
  if (style === 'held') return pitches.map((pitch) => note(0, length, pitch))
  const { stepsPerBeat } = pattern
  if (style === 'beats') {
    return Array.from({ length: Math.ceil(length / stepsPerBeat) }, (_, beat) => beat * stepsPerBeat)
      .flatMap((at) => pitches.map((pitch) => note(at, Math.min(length - at, Math.max(1, stepsPerBeat - 1)), pitch)))
  }
  // One note after the other, two to a beat. The lowest comes back an octave higher, so that three notes fill four places.
  const ladder = pitches.length < 4 ? [...pitches, Math.min(PITCH_MAX, (pitches[0] as number) + 12)] : [...pitches]
  const order = style === 'up' ? ladder : [...ladder, ...ladder.slice(1, -1).reverse()]
  const apart = Math.max(1, Math.round(stepsPerBeat / 2))
  return Array.from({ length: Math.ceil(length / apart) }, (_, i) => note(i * apart, Math.min(apart, length - i * apart), order[i % order.length] as number))
}

export const isInChord = (note: Note, { step, length }: { step: number; length: number }) => note.step >= step && note.step < step + length
export const chordsOverlap = (a: { step: number; length: number }, b: { step: number; length: number }) => a.step < b.step + b.length && b.step < a.step + a.length

/** The pitches a placed chord has now, from low to high. */
const pitchesNow = (pattern: Pattern, chord: PlacedChord) =>
  [...new Set(pattern.notes.filter((note) => note.chord && isInChord(note, chord)).map(({ pitch }) => pitch))].sort((a, b) => a - b)

/** Writes the notes of one placed chord, instead of those it had. */
function write(pattern: Pattern, chords: Chords, chord: PlacedChord): Pattern {
  const before = chords.placed.filter(({ step }) => step < chord.step).at(-1)
  const last = before && pitchesNow(pattern, before)
  const others = pattern.notes.filter((note) => !(note.chord && isInChord(note, chord)))
  const made = notesOf(pattern, chords, chord, chordPitches(pattern, chord, chords.center, last?.length ? last : undefined))
    // A note by hand on the same pitch comes first.
    .filter((note) => !others.some((other) => other.pitch === note.pitch && chordsOverlap(other, note)))
  return { ...pattern, chords, notes: [...others, ...made].sort((a, b) => a.step - b.step || a.pitch - b.pitch) }
}

/** Which of the notes of chords that begin together it is, from the lowest. */
const placeInChord = (note: Note, notes: readonly Note[]) =>
  `${note.step}/${notes.filter((other) => other.chord && other.step === note.step && other.pitch < note.pitch).length}`

/** Writes every chord anew, such as in another key. A note keeps its effect when there still is one in its place. */
export function writeChords(pattern: Pattern, change: Partial<Omit<Chords, 'placed'>> = {}): Pattern {
  if (!pattern.chords) return pattern
  const chords = { ...pattern.chords, ...change }
  const effects = new Map(pattern.notes.flatMap((note) => (note.chord && note.effect ? [[placeInChord(note, pattern.notes), note.effect] as const] : [])))
  const made = chords.placed.reduce(
    (made, chord) => write(made, chords, chord), { ...pattern, chords, notes: pattern.notes.filter((note) => !note.chord) } as Pattern,
  )
  if (effects.size === 0) return made
  return {
    ...made,
    notes: made.notes.map((note) => {
      const effect = note.chord && effects.get(placeInChord(note, made.notes))
      return effect ? { ...note, effect } : note
    }),
  }
}

/** Where chords go at first, for a sound whose notes begin at `low`. */
export const startChords = (low: number): Chords => ({ style: 'held', center: low + 7, placed: [] })

/** Puts a chord somewhere, or null for none. Whatever chord was there goes, with its notes. */
export function setChord(pattern: Pattern, chords: Chords, place: { step: number; length: number }, chord: Chord | null): Pattern {
  const gone = chords.placed.filter((old) => chordsOverlap(old, place))
  const notes = pattern.notes.filter((note) => !(note.chord && gone.some((old) => isInChord(note, old))))
  const added: PlacedChord | null = chord && { degree: chord.degree, kind: chord.kind, step: place.step, length: place.length }
  const placed = [...chords.placed.filter((old) => !gone.includes(old)), ...(added ? [added] : [])].sort((a, b) => a.step - b.step)
  const next = { ...pattern, chords: { ...chords, placed }, notes }
  return added ? write(next, next.chords, added) : next
}

export interface Progression {
  name: string
  /** Steps of the scale, from 0. */
  degrees: readonly number[]
}

const MINOR_ONES: readonly Progression[] = [
  { name: 'Epic', degrees: [0, 5, 2, 6] },
  { name: 'Dark', degrees: [0, 3, 5, 4] },
  { name: 'Falling', degrees: [0, 6, 5, 4] },
  { name: 'Restless', degrees: [0, 5, 0, 6] },
  { name: 'Quiet', degrees: [0, 3, 0, 4] },
]
const MAJOR_ONES: readonly Progression[] = [
  { name: 'Anthem', degrees: [0, 4, 5, 3] },
  { name: 'Bright', degrees: [0, 3, 4, 3] },
  { name: 'Old song', degrees: [0, 5, 3, 4] },
  { name: 'Gentle', degrees: [0, 2, 3, 4] },
  { name: 'Hopeful', degrees: [3, 4, 5, 0] },
]

/** Some that work, in this scale. */
export const progressionsFor = (scale: ScaleId): readonly Progression[] => (chordScale(scale)[2] === 4 ? MAJOR_ONES : MINOR_ONES)

/** Fills the whole loop with a progression, one chord per `length` steps, as often as it fits. */
export function fillChords(pattern: Pattern, chords: Chords, { degrees }: Progression, kind: ChordKind, length: number, grid: Pick<Grid, 'beatsPerBar'>): Pattern {
  const total = patternSteps(pattern, grid)
  const empty: Pattern = { ...pattern, chords: { ...chords, placed: [] }, notes: pattern.notes.filter((note) => !note.chord) }
  let made = empty
  for (let step = 0, i = 0; step < total; step += length, i++) {
    made = setChord(made, made.chords as Chords, { step, length: Math.min(length, total - step) }, { degree: degrees[i % degrees.length] as number, kind })
  }
  return made
}

/** Whether these chords could be placed. */
export const areChordsGood = ({ style, center, placed }: Chords): boolean =>
  CHORD_STYLES.includes(style) && Number.isInteger(center) && center >= 0 && center <= PITCH_MAX &&
  placed.every(({ step, length, degree, kind }, i) =>
    Number.isInteger(step) && step >= 0 && Number.isInteger(length) && length >= 1 && Number.isInteger(degree) && degree >= 0 && degree <= 6 &&
    CHORD_KINDS.includes(kind) && (i === 0 || step >= (placed[i - 1] as PlacedChord).step + (placed[i - 1] as PlacedChord).length))
