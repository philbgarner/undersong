// The screen where a loop is made: its notes in a grid, and how they sound.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ListItem } from 'atomic-tui'
import {
  Button, Checkbox, Column, Dropdown, Label, RadioGroup, Row, Slider, Spacer, Tab, Tabs, TextField, useGrid, useShortcut, useTheme,
} from 'atomic-tui/react'
import type { Filters } from '../../src/index.ts'
import {
  changeInstrument, chordAt, chordName, copyNotes, copySelected, INSTRUMENT_RANGES, isInScale, moveNotes, noteAt, notesInBox, NOTE_EFFECT_KINDS, NOTE_EFFECTS, NOTE_NAMES, pasteNotes, PATTERN_BARS_MAX, patternSteps, PITCH_MAX, pitchName, placeClip, PRESETS, putNote, removeNote, removeNotes, resizeNotes, setBars, setDrumSend,
  setKey, setNoteEffect, setStepsPerBeat, STEPS_PER_BEAT, stepsBetween, withPreset, type Clip, type ClipPlace, type Instrument, type Note, type NoteEffectKind, type NoteSpot, type Pattern, type ScaleId, type Tone,
} from '../../src/synth/index.ts'
import { Panel } from './frames.ts'
import { stemLabel, stemSource, type Bench, type BenchStem } from './bench.ts'
import { ChordBar } from './ChordBar.tsx'
import { EffectControls } from './EffectControls.tsx'
import { EnvelopeShape } from './EnvelopeShape.ts'
import { InstrumentDialog } from './InstrumentDialog.tsx'
import { usePlayKeys } from './keys.ts'
import { EFFECT_ITEMS, effectFromSlider, effectText, effectToSlider } from './noteEffectItems.ts'
import { GRID_LABEL, NoteGrid, type GridRow, type GridSpot } from './NoteGrid.ts'
import { Piano, usePiano } from './Piano.tsx'
import { keyPitch, type PianoKey } from './pianoKeys.ts'
import { SaveButton, type Saving } from './SaveButton.tsx'
import { ENVELOPES, hertz, percent, presetInstrument, SOFT, time, withLength } from './sound.ts'
import { ToneDialog, type Source, type SourceChoice } from './ToneDialog.tsx'
import { Below, Timeline, TIMELINE_HINT } from './Timeline.tsx'
import { setClick, useStep, type Transport } from './useBench.ts'
import { useRecorder } from './useRecorder.ts'
import { useHistory } from './useHistory.ts'
import { useStored } from './useStored.ts'
import { sliderCols, VALUE_COLS, ValueSlider } from './ValueSlider.tsx'

const OCTAVE = 12
/** The most columns for one step: wider ones are harder to read. */
const CELL_MAX = 4
/** More pitches than these at once, some three octaves, are hard to find one's way in. */
const ROWS_MAX = 24

const SCALE_ITEMS: ListItem[] = [
  { id: 'minor-pentatonic', label: 'minor, 5 notes' },
  { id: 'major-pentatonic', label: 'major, 5 notes' },
  { id: 'minor', label: 'minor: sad' },
  { id: 'major', label: 'major: happy' },
  { id: 'dorian', label: 'dorian: folk' },
  { id: 'phrygian', label: 'phrygian: dark' },
  { id: 'lydian', label: 'lydian: dreamy' },
  { id: 'mixolydian', label: 'mixolydian: rock' },
  { id: 'locrian', label: 'locrian: uneasy' },
  { id: 'harmonic-minor', label: 'harmonic minor' },
  { id: 'melodic-minor', label: 'melodic minor' },
  { id: 'phrygian-dominant', label: 'phrygian dominant' },
  { id: 'hungarian-minor', label: 'Hungarian minor' },
  { id: 'blues', label: 'blues' },
  { id: 'whole-tone', label: 'whole tone' },
]
const ROOT_ITEMS: ListItem[] = NOTE_NAMES.map((name, i) => ({ id: `${i}`, label: name }))
const STEP_ITEMS: ListItem[] = STEPS_PER_BEAT.map((steps) => ({ id: `${steps}`, label: `${steps}` }))
const BARS = [1, 2, 4, 8, 16, PATTERN_BARS_MAX]

const MODE_ITEMS: ListItem[] = [
  { id: 'notes', label: 'notes' },
  { id: 'chords', label: 'chords' },
]
const SHAPE_ITEMS: ListItem[] = ENVELOPES.map(({ id, label }) => ({ id, label }))
/** From here on the envelope is beside the sliders. */
const WIDE_COLS = 128
const ENVELOPE_ROWS = 5
/** The rows of a tab, with its header. */
/** Everything around the notes but the tabs: the menu, the frames, the buttons. */
const AROUND = 14
const TAB_ROWS = { wide: 9, high: 12, compact: 14 }

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** The rows from low to high. A note outside the scale has its row too, or it would be heard but not seen. */
function rowsOf(pattern: Pattern, all: boolean, more: readonly Note[] = []): GridRow[] {
  // The first drum is at the bottom, as the lowest.
  if (pattern.drums) return pattern.drums.map(({ name }, pitch) => ({ pitch, label: name, isRoot: false }))
  const used = new Set([...pattern.notes, ...more].map(({ pitch }) => pitch))
  return Array.from({ length: PITCH_MAX + 1 }, (_, pitch) => pitch)
    .filter((pitch) => all || isInScale(pattern, pitch) || used.has(pitch))
    .map((pitch) => ({ pitch, label: pitchName(pitch), isRoot: pitch % OCTAVE === pattern.root, isOutside: !isInScale(pattern, pitch) }))
}

/** The lowest pitch to show at first. */
function firstLow(pattern: Pattern): number {
  if (pattern.notes.length > 0) return Math.min(...pattern.notes.map(({ pitch }) => pitch))
  return PRESETS.find(({ id }) => id === pattern.preset)?.low ?? 60
}

/** What the pressed mouse button is doing. */
interface Drag {
  /** The pattern before the press, or with a new note: every move starts from there again. */
  base: Pattern
  note: Note
  kind: 'length' | 'paint' | 'erase'
  /** Where the mouse was pressed. */
  from: number
  /** The pitch it has now, to hear it again only when that changes. */
  pitch: number
  /** Whether the press was on a note that was there, and nothing has moved since. */
  isClick: boolean
  group: string
}

/** The same with the arrow, which moves notes that are chosen, makes them longer, or draws a box to choose some. */
type Hold =
  | { kind: 'move' | 'length'; base: Pattern; spots: readonly NoteSpot[]; on: NoteSpot; from: GridSpot; at: GridSpot; group: string }
  | { kind: 'box'; from: GridSpot; at: GridSpot; kept: readonly NoteSpot[] }

const pianoName = (key: PianoKey, start: number, drums: number | null, nameOf: (pitch: number) => string) => {
  const pitch = keyPitch(key, start, drums)
  return pitch === null ? null : nameOf(pitch)
}
const sameSpot = (a: NoteSpot, b: NoteSpot) => a.step === b.step && a.pitch === b.pitch

/** What was copied last. It outlives the editor, so that it can go into another loop. */
let clipboard: Clip | null = null

export interface LoopEditorProps {
  bench: Bench
  stem: BenchStem
  pattern: Pattern
  playing: boolean
  /** The beats of a count-in that are left, or null. */
  countIn: number | null
  loading: boolean
  withOthers: boolean
  onWithOthers(value: boolean): void
  onChange(pattern: Pattern): void
  onRename(name: string): void
  /** `countIn`: the beats of a click before it starts. */
  onPlay(countIn: number): void
  transport: Transport
  saving: Saving
  onCuts(cuts: Filters): void
  /** Gives the other stems the same echo and room. */
  onShare(): void
  /** Begins a note, which goes on until the function it returns is called. */
  onHold(instrument: Instrument, pitch: number): () => void
  onDone(): void
  onTry(instrument: Instrument, pitches: readonly number[], seconds: number): void
  /** One of its notes, with the effect that has. */
  onTryNote(pattern: Pattern, note: Note): void
  /** The stems a tone can be cut from. */
  sounds: readonly { id: string; name: string }[]
  onLoad(from: SourceChoice): Promise<Source>
  /** Begins with choosing a sound for the tone. */
  startWithTone: boolean
}

export function LoopEditor(props: LoopEditorProps) {
  const { bench, stem, pattern, playing, loading, onTry } = props
  const { bpm, beatsPerBar } = bench
  const { cols, rows: screenRows } = useGrid()
  const { colors } = useTheme()
  const active = useMemo(() => ({ background: colors.accent, text: colors.accentText, hoverBg: colors.accent, pressedBg: colors.accent }), [colors])
  const { change, undo, cancel, canUndo } = useHistory(pattern, props.onChange)
  const step = useStep(pattern, beatsPerBar)
  const [low, setLow] = useState(() => firstLow(pattern))
  const [shownNotes, setShownNotes] = useStored('all-notes', ['on', 'off'], 'on')
  const all = shownNotes === 'on'
  const [tab, setTab] = useState('sound')
  /** What the piano plays is written into the loop. Only while the piano is on the screen, so that it can't be forgotten. */
  const [isRecording, setRecording] = useState(false)
  const [tool, setTool] = useState<'pencil' | 'arrow'>('pencil')
  const [picked, setPicked] = useState<readonly NoteSpot[]>([])
  const [hold, setHold] = useState<Hold | null>(null)
  const [page, setPage] = useState(0)
  const [drum, setDrum] = useState(0)
  const [more, setMore] = useState(false)
  /** The dialog for a tone is open. What it changes goes by this name, to be taken back as one. */
  const [cutting, setCutting] = useState<string | null>(props.startWithTone ? 'tone' : null)
  const [mode, setMode] = useState<'notes' | 'chords'>(pattern.chords?.placed.length ? 'chords' : 'notes')
  /** The effect that a click gives to a note. Null: clicks write notes. */
  const [effect, setEffect] = useState<NoteEffectKind | null>(null)
  const [amounts, setAmounts] = useState<Partial<Record<NoteEffectKind, number>>>({})
  /** The note that got it last, which follows the slider. */
  const [given, setGiven] = useState<Pick<Note, 'step' | 'pitch'> | null>(null)
  const [clip, setClip] = useState(clipboard)
  /** Where the copied notes are held over the grid, until they are placed. */
  const [ghostAt, setGhostAt] = useState<ClipPlace | null>(null)
  const isGhostHeld = useRef(false)
  /** Where the next paste begins, so that several in a row follow each other. */
  const nextPaste = useRef<number | null>(null)
  const drag = useRef<Drag | null>(null)
  const drags = useRef(0)
  useShortcut('Ctrl+Z', undo, { enabled: canUndo })

  const { drums, stepsPerBeat, notes, bars } = pattern
  const isDrums = drums !== undefined
  const instrument = drums?.[drum]?.instrument ?? pattern.instrument
  const soundName = drums?.[drum]?.name ?? stemLabel(stem)

  // As many whole bars as fit, or beats where not even one bar does.
  const room = cols - GRID_LABEL - 4
  const total = patternSteps(pattern, bench)
  const perBar = beatsPerBar * stepsPerBeat
  const fitting = Math.floor(room / 2 / stepsPerBeat)
  const beats = fitting >= beatsPerBar ? Math.floor(fitting / beatsPerBar) * beatsPerBar : Math.max(1, Math.min(beatsPerBar, Math.floor(room / stepsPerBeat)))
  const perPage = Math.min(total, beats * stepsPerBeat)
  const pages = Math.ceil(total / perPage)
  const shownPage = Math.min(page, pages - 1)
  const from = shownPage * perPage
  const to = Math.min(total, from + perPage)
  const cell = clamp(Math.floor(room / perPage), 1, CELL_MAX)

  const [clicks, setClicks] = useStored('click', ['on', 'off'], 'on')
  const [counts, setCounts] = useStored('count-in', ['on', 'off'], 'on')
  // It is there to play along with, so only while the piano is.
  const isClicking = clicks === 'on' && tab === 'keys'
  useEffect(() => {
    setClick(isClicking)
    return () => setClick(false)
  }, [isClicking])
  /** One bar, or two short ones. */
  const play = () => props.onPlay(isRecording && counts === 'on' ? beatsPerBar * (beatsPerBar < 3 ? 2 : 1) : 0)

  const { range, caret } = props.transport
  const marked = range && { from: Math.round(range.from * stepsPerBeat), to: Math.min(total, Math.round(range.to * stepsPerBeat)) }
  const recorder = useRecorder({
    isOn: isRecording && playing, bpm, beatsPerBar, stepsPerBeat, total, part: marked ?? { from: 0, to: total }, isDrums,
    onWrite: (played, round) => change(played.filter((note) => note.step < total).reduce(putNote, pattern), round),
  })
  const seenNotes = useMemo(() => recorder.notes.reduce(putNote, pattern).notes, [recorder.notes, pattern])

  const canPaste = clip !== null && clip.isDrums === isDrums
  const ghost = useMemo(() => (clip && canPaste && ghostAt ? placeClip(pattern, clip, ghostAt, bench) : null), [pattern, clip, canPaste, ghostAt, bench])
  const isPasting = ghost !== null
  // Notes from another key can be on rows that aren't there yet.
  const rows = useMemo(() => rowsOf(pattern, all, isPasting && clip ? clip.notes : recorder.notes), [pattern, all, isPasting, clip, recorder.notes])
  const wide = cols >= WIDE_COLS
  const compact = cols < 100 || screenRows < 30
  const tabsLeast = compact ? TAB_ROWS.compact : wide ? TAB_ROWS.wide : TAB_ROWS.high
  const height = Math.min(rows.length, Math.max(ROWS_MAX, drums?.length ?? 0), Math.max(isDrums ? rows.length : 8, screenRows - AROUND - tabsLeast - (mode === 'chords' ? 5 : 0)))
  const lowest = isDrums ? 0 : clamp(rows.findIndex(({ pitch }) => pitch >= low), 0, rows.length - height)
  const shown = useMemo(() => rows.slice(lowest, lowest + height).reverse(), [rows, lowest, height])
  const scroll = (by: number) => {
    const next = rows[clamp(lowest + by, 0, rows.length - height)]
    if (next && !isDrums) setLow(next.pitch)
  }

  /** Scrolls no further than it has to. */
  const showPitch = (pitch: number) => {
    const at = rows.findIndex((row) => row.pitch >= pitch)
    if (isDrums || at < 0 || (at >= lowest && at < lowest + height)) return
    const next = rows[at < lowest ? at : at - height + 1]
    if (next) setLow(next.pitch)
  }

  const effectSteps = isDrums ? stepsPerBeat : 0
  const effectAt = (kind: NoteEffectKind) => effectToSlider(kind, amounts[kind] ?? NOTE_EFFECTS[kind].start, effectSteps)
  const isGiven = (note: Note) => note.effect?.kind === effect && note.step === given?.step && note.pitch === given.pitch
  const giveEffect = (kind: NoteEffectKind, at: number, pitch: number) => {
    const note = isDrums ? notes.find((one) => one.pitch === pitch && one.step === at) : noteAt(pattern, at, pitch)
    if (!note) return
    const isOff = note.effect?.kind === kind
    const next = setNoteEffect(pattern, note.step, pitch, isOff ? null : { kind, amount: effectFromSlider(kind, effectAt(kind), effectSteps) })
    // What it had stays on the slider, to give it to others.
    if (isOff && note.effect) setAmounts({ ...amounts, [kind]: note.effect.amount })
    setGiven(isOff ? null : { step: note.step, pitch })
    change(next)
    const now = next.notes.find((one) => one.step === note.step && one.pitch === pitch)
    if (now) props.onTryNote(next, now)
  }
  const slideEffect = (kind: NoteEffectKind, at: number) => {
    const amount = effectFromSlider(kind, at, effectSteps)
    setAmounts({ ...amounts, [kind]: amount })
    const note = notes.find(isGiven)
    if (note) change(setNoteEffect(pattern, note.step, note.pitch, { kind, amount }), `effect-${note.step}-${note.pitch}`)
  }
  const hearGiven = () => {
    const note = notes.find(isGiven)
    if (note) props.onTryNote(pattern, note)
  }

  const secondsOf = (length: number) => (length * 60) / bpm / stepsPerBeat
  const hear = (pitch: number, length: number) => {
    const sound = drums?.[pitch]?.instrument ?? pattern.instrument
    if (sound) onTry(sound, [drums?.[pitch]?.pitch ?? pitch], drums ? sound.attack + sound.decay : secondsOf(length))
  }
  /** A note in the middle of what is shown, for a change of the sound itself. */
  const hearSound = () => {
    if (isDrums) hear(drum, 1)
    else hear(notes[0]?.pitch ?? shown[Math.floor(shown.length / 2)]?.pitch ?? low, stepsPerBeat)
  }

  // Undoing can take away notes that were chosen.
  const chosen = useMemo(() => (tool === 'arrow' ? picked.filter((spot) => notes.some((note) => sameSpot(note, spot))) : []), [tool, picked, notes])
  const hasChosen = chosen.length > 0 && !isPasting
  const setMouse = (next: 'pencil' | 'arrow') => {
    setTool(next)
    setPicked([])
    setHold(null)
    setEffect(null)
  }
  const nudge = (steps: number, up: number) => {
    const next = moveNotes(pattern, chosen, { steps, up, exact: all }, bench)
    change(next.pattern, 'nudge')
    setPicked(next.spots)
    if (steps && next.spots[0]) setPage(Math.floor(Math.min(...next.spots.map((spot) => spot.step)) / perPage))
  }
  const lengthen = (by: number) => change(resizeNotes(pattern, chosen, by, bench).pattern, 'lengthen')
  const removeChosen = () => change(removeNotes(pattern, chosen))
  /** The notes that begin in the marked part, as a copy of it has them. */
  const markedNotes = marked ? notes.filter((note) => note.step >= marked.from && note.step < marked.to) : []
  // Notes that are chosen come before a part that is marked.
  const removeSome = () => (hasChosen ? removeChosen() : change(removeNotes(pattern, markedNotes)))
  const canRemove = hasChosen || (markedNotes.length > 0 && !isPasting)
  useShortcut('b', () => setMouse('pencil'), { enabled: !isPasting })
  useShortcut('v', () => setMouse('arrow'), { enabled: !isPasting })
  useShortcut('ArrowLeft', () => nudge(-1, 0), { enabled: hasChosen })
  useShortcut('ArrowRight', () => nudge(1, 0), { enabled: hasChosen })
  useShortcut('ArrowUp', () => nudge(0, 1), { enabled: hasChosen })
  useShortcut('ArrowDown', () => nudge(0, -1), { enabled: hasChosen })
  useShortcut('Shift+ArrowLeft', () => lengthen(-1), { enabled: hasChosen && !isDrums })
  useShortcut('Shift+ArrowRight', () => lengthen(1), { enabled: hasChosen && !isDrums })
  useShortcut('Delete', removeSome, { enabled: canRemove })
  useShortcut('Backspace', removeSome, { enabled: canRemove })
  useShortcut('Escape', () => setPicked([]), { enabled: hasChosen })
  useShortcut('Ctrl+A', () => {
    setMouse('arrow')
    setPicked(notes.map(({ step: at, pitch }) => ({ step: at, pitch })))
  }, { enabled: !isPasting })
  usePlayKeys(play, { withEnter: !isPasting })

  const nameOfPitch = (pitch: number) => drums?.[pitch]?.name ?? pitchName(pitch)
  const piano = usePiano({
    drums: drums?.length ?? null, low: PRESETS.find(({ id }) => id === pattern.preset)?.low ?? 60,
    onHold: (pitch) => {
      const sound = drums?.[pitch]?.instrument ?? pattern.instrument
      if (!sound) return () => {}
      // First, as making the sound can take a moment.
      const written = recorder.begin(pitch)
      if (isRecording && playing) showPitch(pitch)
      const silence = props.onHold(sound, drums?.[pitch]?.pitch ?? pitch)
      return () => {
        written()
        silence()
      }
    },
  })
  useShortcut('r', () => setRecording(!isRecording), { enabled: tab === 'keys' })

  const canCopyPart = markedNotes.length > 0
  const canCopy = hasChosen || canCopyPart
  const copy = () => {
    // Notes that are chosen come before a part that is marked.
    if (hasChosen) {
      clipboard = copySelected(pattern, chosen)
      nextPaste.current = Math.max(...notes.filter((note) => chosen.some((spot) => sameSpot(spot, note))).map((note) => note.step + note.length)) % total
    } else if (marked && canCopyPart) {
      clipboard = copyNotes(pattern, marked.from, marked.to)
      nextPaste.current = marked.to
    }
    setClip(clipboard)
  }
  const cut = () => {
    copy()
    removeSome()
  }
  useShortcut('Ctrl+X', cut, { enabled: canCopy && !isPasting })
  const moveGhost = (next: ClipPlace) => {
    if (!clip || !ghost) return
    const there = placeClip(pattern, clip, next, bench)
    // Not so far that some of it would be lost.
    if (there.notes.length < ghost.notes.length) return
    if (there.from === ghost.from && next.up === ghostAt?.up) return
    setGhostAt({ ...next, step: there.from })
    if (next.up === ghostAt?.up || !pattern.instrument) return
    const first = Math.min(...there.notes.map((note) => note.step))
    const begin = there.notes.filter((note) => note.step === first)
    onTry(pattern.instrument, [...new Set(begin.map((note) => note.pitch))], secondsOf(Math.min(stepsPerBeat, ...begin.map((note) => note.length))))
  }
  const paste = () => {
    if (!clip || !canPaste) return
    const place = { step: nextPaste.current ?? Math.floor(caret * stepsPerBeat + 1e-6), up: 0, exact: all }
    const there = placeClip(pattern, clip, place, bench)
    drag.current = null
    setHold(null)
    setGhostAt({ ...place, step: there.from })
    setPage(Math.floor(there.from / perPage))
    const lowestNote = Math.min(...clip.notes.map(({ pitch }) => pitch))
    if (!isDrums && !shown.some(({ pitch }) => pitch === lowestNote)) setLow(lowestNote)
  }
  const placeGhost = () => {
    if (!clip || !ghost || !ghostAt) return
    change(pasteNotes(pattern, clip, ghostAt, bench))
    // To move them on from there.
    setPicked(ghost.notes.map(({ step: at, pitch }) => ({ step: at, pitch })))
    nextPaste.current = ghost.to >= total ? 0 : ghost.to
    setGhostAt(null)
  }
  /** Its first step and its lowest note go where the mouse is. */
  const holdGhostAt = ({ step: at, pitch }: GridSpot) => {
    if (!clip || !ghostAt) return
    const { exact } = ghostAt
    const up = isDrums ? 0 : stepsBetween(pattern, Math.min(...clip.notes.map((note) => note.pitch)), pitch, exact)
    moveGhost({ ...ghostAt, step: at, up })
  }
  const nudgeGhost = (sideways: number, up: number) => {
    if (!ghost || !ghostAt) return
    const next = clamp(ghost.from + sideways, 0, total - (ghost.to - ghost.from))
    moveGhost({ ...ghostAt, step: next, up: ghostAt.up + (isDrums ? 0 : up) })
    if (sideways) setPage(Math.floor(next / perPage))
  }
  useShortcut('Ctrl+C', copy, { enabled: canCopy && !isPasting })
  useShortcut('Ctrl+V', paste, { enabled: canPaste && !isPasting })
  useShortcut('Escape', () => setGhostAt(null), { enabled: isPasting })
  useShortcut('Enter', placeGhost, { enabled: isPasting })
  useShortcut('ArrowLeft', () => nudgeGhost(-1, 0), { enabled: isPasting })
  useShortcut('ArrowRight', () => nudgeGhost(1, 0), { enabled: isPasting })
  useShortcut('ArrowUp', () => nudgeGhost(0, 1), { enabled: isPasting })
  useShortcut('ArrowDown', () => nudgeGhost(0, -1), { enabled: isPasting })
  const placeName = (at: number) =>
    `Bar ${Math.floor(at / perBar) + 1}, beat ${Math.floor((at % perBar) / stepsPerBeat) + 1}${at % stepsPerBeat ? ` + ${at % stepsPerBeat}/${stepsPerBeat}` : ''}`
  const noteTip = (note: Note): string[] => {
    const chord = note.chord ? chordAt(pattern, note.step) : undefined
    const beatsLong = Math.round((note.length / stepsPerBeat) * 100) / 100
    return [
      drums ? drums[note.pitch]?.name ?? '' : `${pitchName(note.pitch)}${chord ? `, in the chord ${chordName(pattern, chord)}` : ''}`,
      placeName(note.step),
      isDrums ? `Volume ${percent(note.volume)}` : `${beatsLong} ${beatsLong === 1 ? 'beat' : 'beats'} long, volume ${percent(note.volume)}`,
      ...(note.effect ? [`${EFFECT_ITEMS[note.effect.kind].sign} ${effectText(note.effect)}`] : []),
    ]
  }
  const ghostPlace = ghost && ghostAt && [
    placeName(ghost.from),
    ...(isDrums ? [] : [ghostAt.up === 0 ? 'same pitch' : `${Math.abs(ghostAt.up)} ${ghostAt.up > 0 ? 'higher' : 'lower'}`]),
  ].join(', ')

  const pressArrow = (spot: GridSpot) => {
    const { step: at, pitch, shift } = spot
    const note = isDrums ? notes.find((one) => one.pitch === pitch && one.step === at) : noteAt(pattern, at, pitch)
    if (!note) {
      const kept = shift ? chosen : []
      setPicked(kept)
      setHold({ kind: 'box', from: spot, at: spot, kept })
      return
    }
    const on = { step: note.step, pitch }
    const isChosen = chosen.some((one) => sameSpot(one, on))
    if (shift) {
      setPicked(isChosen ? chosen.filter((one) => !sameSpot(one, on)) : [...chosen, on])
      return
    }
    const spots = isChosen ? chosen : [on]
    setPicked(spots)
    // By its end, a note that is longer than one step is made longer or shorter.
    const kind = !isDrums && note.length > 1 && at === note.step + note.length - 1 ? 'length' : 'move'
    setHold({ kind, base: pattern, spots, on, from: spot, at: spot, group: `hold-${drags.current++}` })
    hear(pitch, note.length)
  }
  const dragArrow = (spot: GridSpot) => {
    if (!hold || (hold.at.step === spot.step && hold.at.pitch === spot.pitch)) return
    setHold({ ...hold, at: spot })
    if (hold.kind === 'box') {
      const inBox = notesInBox(pattern, Math.min(hold.from.step, spot.step), Math.max(hold.from.step, spot.step) + 1, pitchesTo(hold.from.pitch, spot.pitch))
      setPicked([...hold.kept, ...inBox.filter((one) => !hold.kept.some((other) => sameSpot(one, other)))])
      return
    }
    const steps = spot.step - hold.from.step
    const up = isDrums ? spot.pitch - hold.from.pitch : stepsBetween(pattern, hold.from.pitch, spot.pitch, all)
    const next = hold.kind === 'length' ? resizeNotes(hold.base, hold.spots, steps, bench) : moveNotes(hold.base, hold.spots, { steps, up, exact: all }, bench)
    change(next.pattern, hold.group)
    setPicked(next.spots)
    if (hold.kind === 'move' && spot.pitch !== hold.at.pitch) hear(spot.pitch, 1)
  }
  const releaseArrow = (cancelled: boolean) => {
    setHold(null)
    if (!hold || hold.kind === 'box') return
    if (cancelled) cancel(hold.group)
    // A click on one of several chooses that one.
    else if (sameSpot(hold.from, hold.at)) setPicked([hold.on])
  }
  /** The pitches shown from one row to another. */
  const pitchesTo = (one: number, other: number) => shown.map(({ pitch }) => pitch).filter((pitch) => pitch >= Math.min(one, other) && pitch <= Math.max(one, other))
  const box = hold?.kind === 'box' && !sameSpot(hold.from, hold.at)
    ? { from: Math.min(hold.from.step, hold.at.step), to: Math.max(hold.from.step, hold.at.step) + 1, pitches: pitchesTo(hold.from.pitch, hold.at.pitch) }
    : null

  const press = (spot: GridSpot) => {
    if (isPasting) {
      isGhostHeld.current = true
      holdGhostAt(spot)
      return
    }
    const { step: at, pitch, shift } = spot
    if (isDrums) setDrum(pitch)
    if (effect) {
      giveEffect(effect, at, pitch)
      return
    }
    if (tool === 'arrow') {
      pressArrow(spot)
      return
    }
    const group = `drag-${drags.current++}`
    const there = isDrums ? notes.find((note) => note.pitch === pitch && note.step === at) : noteAt(pattern, at, pitch)
    if (there && shift) {
      const volume = there.volume <= SOFT ? 1 : SOFT
      change(putNote(removeNote(pattern, there.step, pitch), { ...there, volume }))
      return
    }
    if (there && isDrums) {
      const next = removeNote(pattern, at, pitch)
      drag.current = { base: next, note: there, kind: 'erase', from: at, pitch, isClick: false, group }
      change(next, group)
      return
    }
    if (there) {
      drag.current = { base: removeNote(pattern, there.step, pitch), note: there, kind: 'length', from: at, pitch, isClick: true, group }
      return
    }
    const note: Note = { step: at, pitch, length: 1, volume: shift ? SOFT : 1 }
    const next = putNote(pattern, note)
    drag.current = { base: isDrums ? next : pattern, note, kind: isDrums ? 'paint' : 'length', from: at, pitch, isClick: false, group }
    change(next, group)
    hear(pitch, 1)
  }

  /** Sideways a note gets longer or shorter, up and down it goes to another pitch. */
  const move = (spot: GridSpot) => {
    if (isPasting) {
      holdGhostAt(spot)
      return
    }
    if (tool === 'arrow') {
      dragArrow(spot)
      return
    }
    const { step: at, pitch } = spot
    const now = drag.current
    if (!now) return
    const { base, note, kind, group } = now
    if (kind === 'length') {
      const length = clamp(note.length + at - now.from, 1, total - note.step)
      drag.current = { ...now, pitch, isClick: false }
      change(putNote(base, { ...note, pitch, length }), group)
      if (pitch !== now.pitch) hear(pitch, length)
      return
    }
    const next = kind === 'paint' ? putNote(base, { ...note, step: at }) : removeNote(base, at, note.pitch)
    drag.current = { ...now, base: next }
    change(next, group)
    if (kind === 'paint' && !base.notes.some((one) => one.step === at && one.pitch === note.pitch)) hear(note.pitch, 1)
  }

  const release = (cancelled: boolean) => {
    if (isGhostHeld.current) {
      isGhostHeld.current = false
      if (!cancelled) placeGhost()
      return
    }
    if (tool === 'arrow') {
      releaseArrow(cancelled)
      return
    }
    const now = drag.current
    drag.current = null
    if (now?.isClick) change(now.base)
  }

  const stretch = ({ step: at, pitch }: GridSpot, by: number) => {
    const note = isDrums ? undefined : noteAt(pattern, at, pitch)
    if (!note) return
    const length = clamp(note.length + by, 1, total - note.step)
    change(putNote(removeNote(pattern, note.step, pitch), { ...note, length }))
  }

  const clear = () => change({ ...pattern, notes: [], ...(pattern.chords ? { chords: { ...pattern.chords, placed: [] } } : {}) })

  const presetItems = useMemo<ListItem[]>(
    () => PRESETS.filter(({ sound }) => Boolean(sound.drums) === isDrums).map(({ id, name }) => ({ id, label: name })),
    [isDrums],
  )
  const barItems = useMemo<ListItem[]>(
    () => [...new Set([...BARS, bars])].sort((a, b) => a - b).map((count) => ({ id: `${count}`, label: `${count}` })),
    [bars],
  )
  const effectItems = useMemo<ListItem[]>(
    () => [
      { id: '', label: 'None' },
      ...NOTE_EFFECT_KINDS.filter((kind) => !isDrums || NOTE_EFFECTS[kind].drums).map((kind) => ({ id: kind, label: `${EFFECT_ITEMS[kind].sign} ${EFFECT_ITEMS[kind].label}` })),
    ],
    [isDrums],
  )
  const drumItems = useMemo<ListItem[]>(() => (drums ?? []).map(({ name }, i) => ({ id: `${i}`, label: name })), [drums])
  const setPreset = (id: string) => {
    const preset = PRESETS.find((one) => one.id === id)
    if (!preset) return
    const next = withPreset(pattern, preset)
    // A kit may have fewer drums than the one before.
    const count = next.drums?.length ?? Infinity
    change({ ...next, notes: next.notes.filter(({ pitch }) => pitch < count) })
    setDrum(0)
  }
  const hearTone = (tone: Tone) => pattern.instrument && onTry({ ...pattern.instrument, wave: 'own', tone }, [notes[0]?.pitch ?? low + OCTAVE], 0.5)
  const setTone = (tone: Tone) => {
    change(changeInstrument(pattern, { wave: 'own', tone }), cutting)
    // While the loop plays, it is heard in that.
    if (!playing) hearTone(tone)
  }
  const setSound = (part: Partial<Instrument>, group: string) => change(changeInstrument(pattern, part, drum), `${group}-${drum}`)

  const inside = cols - 4
  const basic = { labelWidth: 11, width: sliderCols(compact ? inside - 12 - VALUE_COLS : 27) }
  const preset = presetInstrument(pattern, drum)
  const envelope = instrument && (
    <Column width="fill" align="stretch">
      <EnvelopeShape width="fill" height={ENVELOPE_ROWS} envelope={instrument} onChange={(part) => setSound(part, 'envelope')} onRelease={hearSound} />
      <Label>
        {`attack ${time(instrument.attack)}, decay ${time(instrument.decay)}, sustain ${percent(instrument.sustain)}, release ${time(instrument.release)}`}
      </Label>
    </Column>
  )
  const hint = (): string => {
    if (ghostPlace) return `${ghostPlace}. ${compact ? 'Click or Enter: place.' : 'Click to place it. Or move it with the arrow keys, and Enter. Esc: cancel.'}`
    if (effect) return `Click a ${isDrums ? 'hit' : 'note'} to give it this effect, again to take it away.${compact ? '' : ` None: back to ${isDrums ? 'hits' : 'notes'}.`}`
    if (hasChosen) {
      const count = `${chosen.length} selected. `
      return compact ? `${count}Drag or arrow keys: move. Del: remove.` : `${count}Drag or arrow keys: move.${isDrums ? '' : ' Shift+◄ ►, or drag an end: length.'} Ctrl+C, X, V. Del: remove.`
    }
    if (tool === 'arrow') return compact ? 'Click, or drag a box. Shift adds.' : `Click a ${isDrums ? 'hit' : 'note'}, or drag a box around some. Shift+click adds more. Ctrl+A: all.`
    return isDrums ? 'Click to add or remove a hit. Shift+click makes it soft.' : `Click: add or remove. Drag: longer, higher, lower.${compact ? '' : ' Shift+click makes a note soft.'}`
  }
  const copyHint = isPasting ? 'Arrow keys move it. Esc: cancel.'
    : hasChosen ? 'Copy and Cut take the selected notes.'
    : canCopy ? 'Copy and Cut take the marked part. Del removes its notes.'
    : `${TIMELINE_HINT} Copy and Cut take that part.`
  const keysHint = (): string => {
    if (props.countIn !== null) return `Get ready: ${props.countIn}`
    if (isRecording && playing) return compact ? 'Play now.' : wide ? 'What you play is written into the loop, on the nearest steps. Undo takes back one round.' : 'What you play is written into the loop.'
    if (isRecording) return compact ? 'Space: start.' : `Press Space to start${counts === 'on' ? '. One bar is counted in' : ''}.`
    if (compact) return isDrums ? 'Keys are drums.' : 'Z, X: octave.'
    if (!wide) return isDrums ? 'Each key is a drum.' : 'Z and X go an octave down and up.'
    return `${isDrums ? 'Each key is a drum.' : 'Z and X go an octave down and up.'} Play along to rehearse. Record writes what you play into the loop.`
  }
  // What the notes leave free makes the piano bigger.
  const tabRows = tabsLeast + clamp(screenRows - AROUND - tabsLeast - height - (mode === 'chords' ? 5 : 0), 0, 3)
  const drumPicker = isDrums && <Dropdown width={13} items={drumItems} value={`${drum}`} onChange={(id) => setDrum(Number(id))} />

  const tools = (
    <>
      <Button style={tool === 'pencil' ? active : undefined} onClick={() => setMouse('pencil')}>{compact ? ' Pencil ' : ' Pencil (B) '}</Button>
      <Button style={tool === 'arrow' ? active : undefined} onClick={() => setMouse('arrow')}>{compact ? ' Arrow ' : ' Arrow (V) '}</Button>
    </>
  )

  const last = Math.floor((to - 1) / perBar) + 1
  const first = Math.floor(from / perBar) + 1
  const where = first === last ? `bar ${first} of ${bars}` : `bars ${first}-${last} of ${bars}`

  return (
    <>
      <Panel title="Loop">
        <Row gap={compact ? 1 : 2}>
          <Button onClick={play}>{compact ? (playing ? ' ■ Stop ' : ' ► Play ') : playing ? ' ■ Stop (Space) ' : ' ► Play (Space) '}</Button>
          <TextField width={compact ? 14 : 24} maxLength={60} placeholder={stemSource(stem)} value={stem.name} onChange={props.onRename} />
          <Checkbox value={props.withOthers} onChange={props.onWithOthers}>{compact ? 'with others' : 'with the other stems'}</Checkbox>
          <Spacer />
          <Button onClick={() => {
            recorder.finish()
            props.onDone()
          }}> Done </Button>
        </Row>
        <Row gap={1}>
          <Label>Bars</Label>
          <Dropdown width={6} items={barItems} value={`${bars}`} onChange={(id) => change(setBars(pattern, Number(id), bench))} />
          <Label>{compact ? 'Steps' : 'Steps per beat'}</Label>
          <Dropdown width={5} items={STEP_ITEMS} value={`${stepsPerBeat}`} onChange={(id) => change(setStepsPerBeat(pattern, Number(id)))} />
          {!isDrums && (
            <>
              <Label>Key</Label>
              <Dropdown width={6} items={ROOT_ITEMS} value={`${pattern.root}`} onChange={(id) => change(setKey(pattern, Number(id), pattern.scale))} />
              <Dropdown width={18} items={SCALE_ITEMS} value={pattern.scale} onChange={(id) => change(setKey(pattern, pattern.root, id as ScaleId))} />
              {!compact && <RadioGroup direction="row" items={MODE_ITEMS} value={mode} onChange={(id) => setMode(id as 'notes' | 'chords')} />}
              {!compact && <Checkbox value={all} onChange={(next) => setShownNotes(next ? 'on' : 'off')}>show all twelve notes</Checkbox>}
            </>
          )}
        </Row>
        {compact && !isDrums && (
          <Row gap={2}>
            <RadioGroup direction="row" items={MODE_ITEMS} value={mode} onChange={(id) => setMode(id as 'notes' | 'chords')} />
            <Checkbox value={all} onChange={(next) => setShownNotes(next ? 'on' : 'off')}>all twelve notes</Checkbox>
          </Row>
        )}
      </Panel>
      {!isDrums && mode === 'chords' && (
        <Panel title="Chords">
          <ChordBar
            pattern={pattern} grid={bench} from={from} to={to} cell={cell} playing={step} compact={compact}
            onChange={change} onShow={(at) => setPage(Math.floor(at / perPage))}
            onHear={(pitches, length) => pattern.instrument && onTry(pattern.instrument, pitches, secondsOf(length))}
          />
        </Panel>
      )}
      <Timeline
        title={isDrums ? 'Hits' : 'Notes'} left={GRID_LABEL} from={from} to={to} cell={cell} beatsPerBar={beatsPerBar} stepsPerBeat={stepsPerBeat} total={total}
        playing={playing} {...props.transport} onShow={(at) => setPage(Math.floor(at / perPage))} isHeld={() => drag.current !== null || hold !== null || isPasting}
      >
        <NoteGrid
          rows={shown} notes={seenNotes} from={from} to={to} cell={cell} stepsPerBeat={stepsPerBeat} stepsPerBar={perBar} isDrums={isDrums}
          onPress={press} onDrag={move} onRelease={release} onScroll={scroll} onStretch={stretch}
          ghost={ghost ?? undefined} chosen={chosen} box={box} onHover={holdGhostAt} tipOf={noteTip}
        />
      </Timeline>
      <Below>
        <Row gap={1}>
          {!compact && tools}
          <Button disabled={shownPage === 0} onClick={() => setPage(shownPage - 1)}> ◄ </Button>
          <Label>{where}</Label>
          <Button disabled={shownPage >= pages - 1} onClick={() => setPage(shownPage + 1)}> ► </Button>
          {!isDrums && <Button onClick={() => scroll(rows.filter(({ pitch }) => pitch < OCTAVE).length)}>{compact ? ' ▲ ' : ' ▲ Higher '}</Button>}
          {!isDrums && <Button onClick={() => scroll(-rows.filter(({ pitch }) => pitch < OCTAVE).length)}>{compact ? ' ▼ ' : ' ▼ Lower '}</Button>}
          <Button disabled={!canUndo} onClick={undo}> Undo </Button>
          <Button disabled={notes.length === 0} onClick={clear}> Clear </Button>
        </Row>
        <Row gap={1}>
          <Label>Note effect</Label>
          <Dropdown width={24} maxRows={9} items={effectItems} value={effect ?? ''} onChange={(id) => {
            setMouse('pencil')
            setEffect(id === '' ? null : id as NoteEffectKind)
            setGiven(null)
          }} />
          {effect && <Label width={6}>{EFFECT_ITEMS[effect].slider}</Label>}
          {effect && (
            <Slider
              width={compact ? 22 : 28} min={0} max={1} step={0.01} value={effectAt(effect)} format={(at) => EFFECT_ITEMS[effect].format(effectFromSlider(effect, at, effectSteps))}
              onChange={(at) => slideEffect(effect, at)} onCommit={hearGiven}
            />
          )}
        </Row>
        <Label>
          {hint()}
        </Label>
        <Row gap={1}>
          {compact && tools}
          <Button disabled={!isPasting && !canCopy} onClick={isPasting ? () => setGhostAt(null) : copy}>{isPasting ? ' Cancel ' : ' Copy '}</Button>
          {!isPasting && <Button disabled={!canCopy} onClick={cut}> Cut </Button>}
          <Button disabled={!canPaste} onClick={isPasting ? placeGhost : paste}>{isPasting ? ' Place ' : ' Paste '}</Button>
          {!compact && <Label>{copyHint}</Label>}
        </Row>
      </Below>
      <Panel width="fill">
        <Tabs value={tab} onChange={(next) => {
          setTab(next)
          setRecording(false)
        }} width="fill" height={tabRows}>
          <Tab id="sound" label=" Sound ">
            <Row gap={1}>
              <Dropdown width={15} items={presetItems} value={pattern.preset ?? ''} placeholder="Own sound" onChange={setPreset} />
              {drumPicker}
              <Dropdown
                width={compact ? 11 : 14} items={SHAPE_ITEMS} value="" placeholder="Shape..."
                onChange={(id) => {
                  const shape = ENVELOPES.find((one) => one.id === id)
                  if (!shape || !instrument) return
                  const next = changeInstrument(pattern, shape.envelope, drum)
                  change(next)
                  onTry({ ...instrument, ...shape.envelope }, [drums?.[drum]?.pitch ?? notes[0]?.pitch ?? low], secondsOf(stepsPerBeat))
                }}
              />
              <Button onClick={() => setMore(true)}> More... </Button>
              {!isDrums && <Button onClick={() => setCutting(`tone-${drags.current++}`)}>{compact ? 'Own...' : 'Own sound...'}</Button>}
              <Spacer />
              {!compact && <SaveButton disabled={loading} saving={props.saving} />}
            </Row>
            {instrument && (
              <Row gap={2}>
                <Column>
                  <ValueSlider
                    {...basic} label="LP Filter" {...INSTRUMENT_RANGES.cutoff} byRatio step={0.01} format={hertz} value={instrument.cutoff} start={preset?.cutoff}
                    onChange={(cutoff) => setSound({ cutoff }, 'cutoff')}
                  />
                  <ValueSlider
                    {...basic} label="Decay" {...INSTRUMENT_RANGES.decay} byRatio step={0.01} format={time} value={instrument.decay} start={preset?.decay}
                    onChange={(decay) => setSound(withLength(instrument, preset, decay), 'length')}
                  />
                  <ValueSlider
                    {...basic} label="Vibrato" min={0} max={1} typed={INSTRUMENT_RANGES.wobble} step={0.01} format={(value) => `${value.toFixed(2)} st`} value={instrument.wobble} start={preset?.wobble}
                    onChange={(wobble) => setSound({ wobble }, 'wobble')}
                  />
                </Column>
                {wide && envelope}
              </Row>
            )}
            {!wide && envelope}
          </Tab>
          <Tab id="effects" label=" Effects ">
            {drums && (
              <Row gap={1}>
                {drumPicker}
                {([['echo', 'Echo of it'], ['reverb', 'Reverb of it']] as const).map(([kind, label]) => (
                  <Row key={kind} gap={1}>
                    <Label>{compact ? kind : label}</Label>
                    <Slider
                      width={compact ? 14 : 20} min={0} max={1} step={0.05} value={drums[drum]?.[kind] ?? 1} format={percent}
                      onChange={(amount) => change(setDrumSend(pattern, drum, { [kind]: amount }), `send-${kind}-${drum}`)}
                    />
                  </Row>
                ))}
              </Row>
            )}
            <EffectControls
              echo={pattern.echo} reverb={pattern.reverb} cuts={stem} wide={!compact} width={sliderCols(compact ? inside - 13 - VALUE_COLS : Math.floor((inside - 2) / 2) - 13 - VALUE_COLS)}
              onEcho={(echo, setting) => change({ ...pattern, echo }, `echo-${setting}`)} onReverb={(reverb, setting) => change({ ...pattern, reverb }, `reverb-${setting}`)}
              onCuts={props.onCuts} onShare={props.onShare}
            />
          </Tab>
          <Tab id="keys" label=" Keys ">
            <Piano piano={piano} rows={tabRows - 3} isKit={isDrums} nameOf={(key) => pianoName(key, piano.start, drums?.length ?? null, nameOfPitch)} />
            <Row gap={1}>
              <Button style={isRecording ? active : undefined} onClick={() => setRecording(!isRecording)}>{isRecording ? ' ● Recording (R) ' : ' ○ Record (R) '}</Button>
              <Checkbox value={clicks === 'on'} onChange={(next) => setClicks(next ? 'on' : 'off')}>click</Checkbox>
              <Checkbox value={counts === 'on'} onChange={(next) => setCounts(next ? 'on' : 'off')}>count-in</Checkbox>
              <Label>{keysHint()}</Label>
            </Row>
          </Tab>
        </Tabs>
      </Panel>
      {cutting && pattern.instrument && (
        <ToneDialog
          sounds={props.sounds} onLoad={props.onLoad} tone={pattern.instrument.tone} onChange={setTone} onHear={hearTone} onUse={() => setCutting(null)}
          onCancel={() => {
            cancel(cutting)
            setCutting(null)
          }}
        />
      )}
      {instrument && <InstrumentDialog open={more} name={soundName} instrument={instrument} preset={preset} onChange={setSound} onClose={() => setMore(false)} />}
    </>
  )
}
