import { effectProblems } from '../effects/effects.ts'
import { barSeconds } from '../engine/clock.ts'
import type { Grid } from '../model/types.ts'
import { areChordsGood, writeChords } from './chords.ts'
import { isNoteEffectGood } from './noteEffects.ts'
import { TONE_CYCLES_MAX, toneWave } from './tone.ts'
import { INSTRUMENT_RANGES, PRESETS, type Preset, type Range } from './presets.ts'
import { WAVES, type Drum, type Instrument, type Note, type NoteEffect, type Pattern, type PlacedChord, type ScaleId } from './types.ts'

// Editing a pattern. Every function returns a new one and leaves the old one alone.

/** The semitones of each scale above its first note. */
export const SCALES: Readonly<Record<ScaleId, readonly number[]>> = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  'minor-pentatonic': [0, 3, 5, 7, 10],
  'major-pentatonic': [0, 2, 4, 7, 9],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  blues: [0, 3, 5, 6, 7, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  'harmonic-minor': [0, 2, 3, 5, 7, 8, 11],
  'melodic-minor': [0, 2, 3, 5, 7, 9, 11],
  'phrygian-dominant': [0, 1, 4, 5, 7, 8, 10],
  'hungarian-minor': [0, 2, 3, 6, 7, 8, 11],
  'whole-tone': [0, 2, 4, 6, 8, 10],
}

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const
export const PATTERN_BARS_MAX = 32
export const STEPS_PER_BEAT = [1, 2, 3, 4, 6, 8] as const
export const PITCH_MAX = 127
const DRUMS_MAX = 16
const NOTES_MAX = 10_000

/** Such as "C4", which is the middle one. */
export const pitchName = (pitch: number) => `${NOTE_NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`

export const isInScale = ({ root, scale }: Pick<Pattern, 'root' | 'scale'>, pitch: number) =>
  SCALES[scale].includes((((pitch - root) % 12) + 12) % 12)

export const patternSteps = ({ bars, stepsPerBeat }: Pick<Pattern, 'bars' | 'stepsPerBeat'>, { beatsPerBar }: Pick<Grid, 'beatsPerBar'>) =>
  bars * beatsPerBar * stepsPerBeat

export const patternSeconds = ({ bars }: Pick<Pattern, 'bars'>, grid: Grid) => bars * barSeconds(grid)

export function createPattern(preset: Preset = PRESETS[0] as Preset, init: Partial<Pattern> = {}): Pattern {
  return { bars: 4, stepsPerBeat: 4, root: 9, scale: 'minor-pentatonic', ...preset.sound, preset: preset.id, notes: [], ...init }
}

/** Another sound for the same notes. The notes of a drum kit mean something else, so those two can't be swapped. */
export function withPreset(pattern: Pattern, { id, sound }: Preset): Pattern {
  if (Boolean(sound.drums) !== Boolean(pattern.drums)) throw new Error('A drum kit and an instrument can\'t take the place of each other')
  const tone = pattern.instrument?.tone
  return { ...pattern, ...sound, ...(sound.instrument && tone ? { instrument: { ...sound.instrument, tone } } : {}), preset: id }
}

/** Changes its instrument, or one drum of its kit. */
export function changeInstrument(pattern: Pattern, change: Partial<Instrument>, drum = 0): Pattern {
  if (pattern.drums) {
    return { ...pattern, drums: pattern.drums.map((one, i) => (i === drum ? { ...one, instrument: { ...one.instrument, ...change } } : one)) }
  }
  return pattern.instrument ? { ...pattern, instrument: { ...pattern.instrument, ...change } } : pattern
}

/** The same sound, but each drum of a kit says by itself how much of it goes into the echo and the reverb: the kit lets all of that through. */
export function withOwnSends(pattern: Pattern): Pattern {
  const { drums, echo, reverb } = pattern
  if (!drums || (echo.amount === 1 && reverb.amount === 1)) return pattern
  return {
    ...pattern, echo: { ...echo, amount: 1 }, reverb: { ...reverb, amount: 1 },
    drums: drums.map((drum) => ({ ...drum, echo: drum.echo * echo.amount, reverb: drum.reverb * reverb.amount })),
  }
}

/** How much of one drum of a kit goes into the echo and the reverb, whatever the kit had for all of them. The others sound as before. */
export function setDrumSend(pattern: Pattern, drum: number, change: Partial<Pick<Drum, 'echo' | 'reverb'>>): Pattern {
  const own = withOwnSends(pattern)
  return own.drums ? { ...own, drums: own.drums.map((one, i) => (i === drum ? { ...one, ...change } : one)) } : pattern
}

/** Silences one drum of a kit, here and in files, or lets it be heard again. */
export function setDrumMuted(pattern: Pattern, drum: number, isMuted: boolean): Pattern {
  if (!pattern.drums) return pattern
  return {
    ...pattern,
    drums: pattern.drums.map((one, i) => {
      if (i !== drum) return one
      const plain = { ...one }
      delete plain.muted
      return isMuted ? { ...plain, muted: true } : plain
    }),
  }
}

/** The kit with only these drums to be heard, whichever are muted. With none of them, the same kit as before. */
export function soloDrums(pattern: Pattern, solo: ReadonlySet<number>): Pattern {
  if (!pattern.drums || solo.size === 0) return pattern
  return pattern.drums.reduce((made, _, i) => setDrumMuted(made, i, !solo.has(i)), pattern)
}

const soundOf = ({ preset }: Pattern) => PRESETS.find(({ id }) => id === preset)?.sound
/** What was there, if that is the same: a UI can see by it that there is nothing to do. */
const orSame = <T extends object>(before: T, after: T): T => {
  const [old, now] = [new Map(Object.entries(before)), Object.entries(after)]
  return now.length === old.size && now.every(([key, value]) => Object.is(old.get(key), value)) ? before : after
}
const orSameList = <T>(before: readonly T[], after: readonly T[]) => (after.every((one, i) => one === before[i]) ? before : after)

/**
 * The instrument as its preset has it, or those of a kit: of one drum, or without `drum` of all of them. A tone of one's own is
 * kept to go back to. The same pattern if there is nothing to reset.
 */
export function resetInstrument(pattern: Pattern, drum?: number): Pattern {
  const sound = soundOf(pattern)
  const reset = (now: Instrument, first: Instrument | undefined): Instrument =>
    first ? orSame(now, { ...first, ...(now.tone ? { tone: now.tone } : {}) }) : now
  const { drums, instrument } = pattern
  if (drums) {
    const next = drums.map((one, i) => (drum === undefined || i === drum ? orSame(one, { ...one, instrument: reset(one.instrument, sound?.drums?.[i]?.instrument) }) : one))
    return orSame(pattern, { ...pattern, drums: orSameList(drums, next) })
  }
  return instrument ? orSame(pattern, { ...pattern, instrument: reset(instrument, sound?.instrument) }) : pattern
}

/**
 * The echo and reverb as the preset has them. With `drum` only how much of that drum of a kit goes into them, and the others
 * sound as before. The same pattern if there is nothing to reset.
 */
export function resetEffects(pattern: Pattern, drum?: number): Pattern {
  const sound = soundOf(pattern)
  if (!sound) return pattern
  const resetSend = (one: Drum, i: number): Drum => {
    const first = sound.drums?.[i]
    return first && (drum === undefined || i === drum) ? orSame(one, { ...one, echo: first.echo, reverb: first.reverb }) : one
  }
  if (drum === undefined) {
    const { drums, echo, reverb } = pattern
    return orSame(pattern, {
      ...pattern, echo: orSame(echo, sound.echo), reverb: orSame(reverb, sound.reverb), ...(drums ? { drums: orSameList(drums, drums.map(resetSend)) } : {}),
    })
  }
  const own = withOwnSends(pattern)
  if (!own.drums) return pattern
  const drums = orSameList(own.drums, own.drums.map(resetSend))
  return drums === own.drums ? pattern : { ...own, drums }
}

/** Whether anything goes into the echo or the reverb of a pattern. */
export const hasSend = (pattern: Pattern, kind: 'echo' | 'reverb'): boolean =>
  pattern[kind].amount > 0 && (pattern.drums?.some((drum) => drum[kind] > 0) ?? true)

/** The note that sounds there, also when it began before. */
export const noteAt = ({ notes }: Pattern, step: number, pitch: number): Note | undefined =>
  notes.find((note) => note.pitch === pitch && step >= note.step && step < note.step + note.length)

/** Adds a note. One pitch sounds once at a time: what was there makes room. */
export function putNote(pattern: Pattern, note: Note): Pattern {
  const end = note.step + note.length
  const notes = pattern.notes.flatMap((old) => {
    if (old.pitch !== note.pitch || old.step >= end || old.step + old.length <= note.step) return [old]
    return old.step < note.step ? [{ ...old, length: note.step - old.step }] : []
  })
  return { ...pattern, notes: [...notes, note].sort((a, b) => a.step - b.step || a.pitch - b.pitch) }
}

/** Takes out the note that begins there. */
export const removeNote = (pattern: Pattern, step: number, pitch: number): Pattern => ({
  ...pattern, notes: pattern.notes.filter((note) => note.step !== step || note.pitch !== pitch),
})

/** Gives the note that begins there an effect instead of the one it has, or takes that away with null. */
export const setNoteEffect = (pattern: Pattern, step: number, pitch: number, effect: NoteEffect | null): Pattern => ({
  ...pattern,
  notes: pattern.notes.map((note) => {
    if (note.step !== step || note.pitch !== pitch) return note
    const plain = { ...note }
    delete plain.effect
    return effect ? { ...plain, effect } : plain
  }),
})

/** Longer: the bars there are repeat. Shorter: the last ones go. */
export function setBars(pattern: Pattern, bars: number, grid: Pick<Grid, 'beatsPerBar'>): Pattern {
  const before = patternSteps(pattern, grid)
  const after = patternSteps({ ...pattern, bars }, grid)
  const notes: Note[] = []
  const placed: PlacedChord[] = []
  for (let from = 0; from < after; from += before) {
    for (const note of pattern.notes) {
      if (note.step >= before || from + note.step >= after) continue
      notes.push({ ...note, step: from + note.step, length: Math.min(note.length, after - from - note.step) })
    }
    for (const chord of pattern.chords?.placed ?? []) {
      if (chord.step >= before || from + chord.step >= after) continue
      placed.push({ ...chord, step: from + chord.step, length: Math.min(chord.length, before - chord.step, after - from - chord.step) })
    }
  }
  return { ...pattern, bars, notes, ...(pattern.chords ? { chords: { ...pattern.chords, placed } } : {}) }
}

/** A finer or coarser grid. Notes stay where they are in time, or as near as the new steps allow. */
export function setStepsPerBeat(pattern: Pattern, stepsPerBeat: number): Pattern {
  const factor = stepsPerBeat / pattern.stepsPerBeat
  const placed: PlacedChord[] = []
  for (const chord of pattern.chords?.placed ?? []) {
    const step = Math.round(chord.step * factor)
    const length = Math.round((chord.step + chord.length) * factor) - step
    // Of chords that are too short for the new steps, one stays.
    if (length > 0) placed.push({ ...chord, step, length })
  }
  const chords = pattern.chords ? { chords: { ...pattern.chords, placed } } : {}
  return pattern.notes.reduce(
    (made, note) => putNote(made, { ...note, step: Math.round(note.step * factor), length: Math.max(1, Math.round(note.length * factor)) }),
    { ...pattern, ...chords, stepsPerBeat, notes: [] } as Pattern,
  )
}

/** Another key. Between scales of the same size a melody keeps its shape, else every note goes to the nearest one there is. */
export function setKey(pattern: Pattern, root: number, scale: ScaleId): Pattern {
  if (pattern.drums) return { ...pattern, root, scale }
  // Up or down, whichever is nearer.
  const shift = ((((root - pattern.root) % 12) + 18) % 12) - 6
  const from = SCALES[pattern.scale]
  const to = SCALES[scale]
  const move = (pitch: number): number => {
    const above = (((pitch - pattern.root) % 12) + 12) % 12
    const degree = from.indexOf(above)
    if (degree >= 0 && from.length === to.length) return pitch - above + (to[degree] as number) + shift
    const near = [0, -1, 1, -2, 2].find((off) => isInScale({ root, scale }, pitch + shift + off)) ?? 0
    return pitch + shift + near
  }
  // Chords are written anew in the new key. Only the other notes have to be moved.
  const isWritten = (note: Note) => note.chord === true && pattern.chords !== undefined
  const moved = pattern.notes.filter((note) => !isWritten(note)).reduce(
    (made, note) => putNote(made, { ...note, pitch: Math.min(PITCH_MAX, Math.max(0, move(note.pitch))) }),
    { ...pattern, root, scale, notes: [] } as Pattern,
  )
  return writeChords({ ...moved, notes: [...moved.notes, ...pattern.notes.filter(isWritten)] })
}

const within = (value: number, { min, max }: Range) => value >= min && value <= max
const whole = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max

function instrumentProblems(instrument: Instrument, what: string): string[] {
  const problems = (Object.keys(INSTRUMENT_RANGES) as (keyof typeof INSTRUMENT_RANGES)[])
    .filter((key) => !within(instrument[key], INSTRUMENT_RANGES[key]))
    .map((key) => `The "${key}" of ${what} must be from ${INSTRUMENT_RANGES[key].min} to ${INSTRUMENT_RANGES[key].max}`)
  if (!WAVES.includes(instrument.wave)) problems.push(`The wave "${instrument.wave}" of ${what} doesn't exist`)
  const { tone } = instrument
  if (instrument.wave === 'own' && !tone) problems.push(`The sound of ${what} is missing`)
  if (tone && !(whole(tone.cycles, 1, TONE_CYCLES_MAX) && toneWave(tone))) problems.push(`The sound of ${what} is damaged`)
  return problems
}

/** What is wrong with a pattern, in words. Empty when it can be rendered. */
export function validatePattern(pattern: Pattern): string[] {
  const { bars, stepsPerBeat, root, scale, instrument, drums, echo, reverb, notes } = pattern
  const problems: string[] = []
  const check = (ok: boolean, problem: string) => {
    if (!ok) problems.push(problem)
  }
  check(whole(bars, 1, PATTERN_BARS_MAX), `A loop must have from 1 to ${PATTERN_BARS_MAX} bars`)
  check((STEPS_PER_BEAT as readonly number[]).includes(stepsPerBeat), `A beat can't have ${stepsPerBeat} steps`)
  check(whole(root, 0, 11), 'The first note of the scale must be from 0 to 11')
  check(Object.hasOwn(SCALES, scale), `The scale "${scale}" doesn't exist`)
  problems.push(...effectProblems({ echo, reverb }, 'the loop'))
  check(Boolean(instrument) !== Boolean(drums), 'A loop needs either an instrument or drums')
  if (instrument) problems.push(...instrumentProblems(instrument, 'the instrument'))
  if (drums) check(drums.length >= 1 && drums.length <= DRUMS_MAX, `A kit must have from 1 to ${DRUMS_MAX} drums`)
  for (const drum of drums ?? []) {
    check(whole(drum.pitch, 0, PITCH_MAX), `The pitch of "${drum.name}" must be from 0 to ${PITCH_MAX}`)
    check(within(drum.echo, { min: 0, max: 1 }) && within(drum.reverb, { min: 0, max: 1 }), `The echo and reverb of "${drum.name}" must be from 0 to 1`)
    problems.push(...instrumentProblems(drum.instrument, `"${drum.name}"`))
  }
  check(!pattern.chords || (!drums && areChordsGood(pattern.chords)), 'The chords are out of range')
  check(notes.length <= NOTES_MAX, `A loop can't have more than ${NOTES_MAX} notes`)
  const highest = drums ? drums.length - 1 : PITCH_MAX
  const isGood = ({ step, length, pitch, volume }: Note) =>
    whole(step, 0, Infinity) && whole(length, 1, Infinity) && whole(pitch, 0, highest) && within(volume, { min: 0, max: 1 })
  check(notes.every(isGood), 'A note is out of range')
  check(notes.every(({ effect }) => !effect || isNoteEffectGood(effect, Boolean(drums))), 'The effect of a note is out of range')
  return problems
}
