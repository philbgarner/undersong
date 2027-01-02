// The screen where a loop is made: its notes in a grid, and how they sound.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ListItem } from 'atomic-tui'
import {
  Button, Checkbox, Dropdown, Label, RadioGroup, Row, Scroll, Spacer, Tab, Tabs, TextField, useShortcut, useTheme,
} from 'atomic-tui/react'
import { FILTER_HERTZ, type Filters } from '../../src/index.ts'
import {
  changeInstrument, chordAt, chordName, copyNotes, copySelected, isInScale, moveNotes, noteAt, notesInBox, NOTE_EFFECT_KINDS, NOTE_EFFECTS, NOTE_NAMES, pasteNotes, PATTERN_BARS_MAX, patternSteps, PITCH_MAX, pitchName, placeClip, PRESETS, putNote, removeNote, removeNotes, setDrumMuted, resetEffects, resetInstrument, resizeNotes, setBars, setDrumSend,
  setKey, setNoteEffect, setStepsPerBeat, STEPS_PER_BEAT, stepsBetween, withPreset, type Clip, type ClipPlace, type Instrument, type Note, type NoteEffectKind, type NoteSpot, type Pattern, type ScaleId, type Tone,
} from '../../src/synth/index.ts'
import { Panel } from './frames.ts'
import { stemLabel, stemSource, type Bench, type BenchStem } from './bench.ts'
import { ChordBar } from './ChordBar.tsx'
import { DrumHeads, headCols } from './DrumHeads.tsx'
import { EffectControls } from './EffectControls.tsx'
import { usePlayKeys } from './keys.ts'
import { EFFECT_ITEMS, effectFromSlider, effectText, effectToSlider } from './noteEffectItems.ts'
import { GRID_LABEL, NoteGrid, type GridRow, type GridSpot } from './NoteGrid.ts'
import { Piano, usePiano } from './Piano.tsx'
import { keyPitch, type PianoKey } from './pianoKeys.ts'
import { SaveButton, type Saving } from './SaveButton.tsx'
import { percent, presetInstrument, SOFT } from './sound.ts'
import { SynthPanel, synthRows } from './SynthPanel.tsx'
import { ToneDialog, type Source, type SourceChoice } from './ToneDialog.tsx'
import { Below, SCROLL_ROWS, Timeline, TIMELINE_HINT } from './Timeline.tsx'
import { drumLevel, setClick, useStep, type Transport } from './useBench.ts'
import { useRecorder } from './useRecorder.ts'
import { useSpan } from './useSpan.ts'
import { useHistory } from './useHistory.ts'
import { useStored } from './useStored.ts'
import { BeforeTurn, Fader, KNOB_ROWS } from './Turnable.tsx'
import { StudioWindow, useRoom, useWindows } from './windows.tsx'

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
/** From here on there is room for longer hints. */
const WIDE_COLS = 128
/** Everything around the notes but the tabs: the menu, the frames, the buttons. */
const AROUND = 14
/** The rows of a tab before the synth: its header, and the row with the preset. */
const TAB_HEAD = 3
/** Of a tab: with all of the synth where that is in one row, else it scrolls. */
const TAB_ROWS = 16
/** The echo, the reverb and the filter below the synth of a drum. */
const DRUM_EFFECTS = 9

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** The rows from low to high. A note outside the scale has its row too, or it would be heard but not seen. */
function rowsOf(pattern: Pattern, all: boolean, more: readonly Note[] = []): GridRow[] {
  // The first drum is at the bottom, as the lowest.
  if (pattern.drums) return pattern.drums.map(({ name }, pitch) => ({ pitch, label: name, isRoot: false }))
  const used = new Set([...pattern.notes, ...more].map(({ pitch }) => pitch))
  return Array.from({ length: PITCH_MAX + 1 }, (_, pitch) => pitch)
    .filter((pitch) => all || isInScale(pattern, pitch) || used.has(pitch))
    .map((pitch) => ({ pitch, label: pitchName(pitch), isRoot: pitch % OCTAVE === pattern.root, isOutside: !isInScale(pattern, pitch), key: pitchName(pitch).includes('#') ? 'black' : 'white' }))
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

/** Null: it is at its default already. */
type ResetAction = (() => void) | null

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
  /** The drums that are heard alone. */
  drumSolo: ReadonlySet<number>
  onDrumSolo(drum: number, isMore: boolean): void
  /** Begins with choosing a sound for the tone. */
  startWithTone: boolean
}

export function LoopEditor(props: LoopEditorProps) {
  const { bench, stem, pattern, playing, loading, onTry } = props
  const { bpm, beatsPerBar } = bench
  const { cols, rows: screenRows } = useRoom()
  const { colors } = useTheme()
  const active = useMemo(() => ({ background: colors.accent, text: colors.accentText, hoverBg: colors.accent, pressedBg: colors.accent }), [colors])
  const { change, undo, split, cancel, canUndo } = useHistory(pattern, props.onChange)
  const step = useStep(pattern, beatsPerBar)
  const [low, setLow] = useState(() => firstLow(pattern))
  const [shownNotes, setShownNotes] = useStored('all-notes', ['on', 'off'], 'on')
  const all = shownNotes === 'on'
  const windows = useWindows()
  const [openTab, setTab] = useState('sound')
  const isDrums = pattern.drums !== undefined
  // What is in a window of its own has no tab.
  const isApart = { synth: windows.isOpen('synth'), effects: windows.isOpen('effects'), keys: windows.isOpen('keyboard') }
  const tabs = [
    // Everything about a drum is in one.
    ...(isDrums ? (isApart.synth && isApart.effects ? [] : ['sound']) : [...(isApart.synth ? [] : ['sound']), ...(isApart.effects ? [] : ['effects'])]),
    ...(isApart.keys ? [] : ['keys']),
  ]
  const tab = tabs.includes(openTab) ? openTab : tabs[0]
  const hasKeys = isApart.keys || tab === 'keys'
  /** What the piano plays is written into the loop. Only while the piano is on the screen, so that it can't be forgotten. */
  const [wantsRecording, setRecording] = useState(false)
  const isRecording = wantsRecording && hasKeys
  const [tool, setTool] = useState<'pencil' | 'arrow'>('pencil')
  const [picked, setPicked] = useState<readonly NoteSpot[]>([])
  const [hold, setHold] = useState<Hold | null>(null)
  const [drum, setDrum] = useState(0)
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
  const instrument = drums?.[drum]?.instrument ?? pattern.instrument

  // As many whole bars as fit, or beats where not even one bar does.
  const head = isDrums ? headCols(cols < 100) : GRID_LABEL
  const room = cols - head - 4
  const total = patternSteps(pattern, bench)
  const perBar = beatsPerBar * stepsPerBeat
  const fitting = Math.floor(room / 2 / stepsPerBeat)
  const beats = fitting >= beatsPerBar ? Math.floor(fitting / beatsPerBar) * beatsPerBar : Math.max(1, Math.min(beatsPerBar, Math.floor(room / stepsPerBeat)))
  const perPage = Math.min(total, beats * stepsPerBeat)
  const snap = beats % beatsPerBar === 0 ? perBar : stepsPerBeat
  const span = useSpan(total, perPage, snap)
  const { from, to } = span
  /** Everything around the notes but the tabs, with the scrollbar where there is one. */
  const around = AROUND + (perPage < total ? SCROLL_ROWS : 0)
  const cell = clamp(Math.floor(room / perPage), 1, CELL_MAX)

  const [clicks, setClicks] = useStored('click', ['on', 'off'], 'on')
  const [counts, setCounts] = useStored('count-in', ['on', 'off'], 'on')
  // It is there to play along with, so only while the piano is.
  const isClicking = clicks === 'on' && hasKeys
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
  const leastTabs = tabs.length > 0 ? TAB_ROWS : 0
  const height = Math.min(rows.length, Math.max(ROWS_MAX, drums?.length ?? 0), Math.max(isDrums ? rows.length : 8, screenRows - around - leastTabs - (mode === 'chords' ? 5 : 0)))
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

  const secondsOf = (length: number) => (length * 60) / bpm / stepsPerBeat
  const hear = (pitch: number, length: number) => {
    const sound = drums?.[pitch]?.instrument ?? pattern.instrument
    if (sound) onTry(sound, [drums?.[pitch]?.pitch ?? pitch], drums ? sound.attack + sound.decay : secondsOf(length))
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
    if (steps && next.spots[0]) span.show(Math.min(...next.spots.map((spot) => spot.step)))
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
  useShortcut('r', () => setRecording(!isRecording), { enabled: hasKeys })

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
    span.show(there.from)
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
    if (sideways) span.show(next)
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
  /** Of a kit, one drum or all of them. An instrument has nothing but itself, so one button does. */
  const resetButtons = (one: ResetAction, all: ResetAction) => (
    <>
      {isDrums && <Button disabled={one === null} onClick={() => one?.()}>{compact ? 'Reset' : 'Reset to default'}</Button>}
      <Button disabled={all === null} onClick={() => all?.()}>{isDrums ? (compact ? 'Reset all' : 'Reset all to default') : compact ? 'Reset' : 'Reset to default'}</Button>
    </>
  )
  const resetTo = (next: Pattern): ResetAction => (next === pattern ? null : () => change(next))
  // The cuts are the stem's, not the pattern's.
  const hasCuts = (stem.lowCut ?? FILTER_HERTZ.min) > FILTER_HERTZ.min || (stem.highCut ?? FILTER_HERTZ.max) < FILTER_HERTZ.max
  const plainEffects = resetEffects(pattern)
  const resetAllEffects: ResetAction = plainEffects === pattern && !hasCuts ? null : () => {
    change(plainEffects)
    if (hasCuts) props.onCuts({ lowCut: FILTER_HERTZ.min, highCut: FILTER_HERTZ.max })
  }
  const preset = presetInstrument(pattern, drum)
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
  // What the notes leave free makes the knobs and the piano bigger.
  const spare = screenRows - around - leastTabs - height - (mode === 'chords' ? 5 : 0)
  const synthMost = TAB_HEAD + synthRows(inside, KNOB_ROWS.big) + (isDrums && !isApart.effects ? DRUM_EFFECTS : 0)
  const tabRows = TAB_ROWS + clamp(spare, 0, synthMost - TAB_ROWS)
  const knobRows = tabRows === synthMost ? KNOB_ROWS.big : KNOB_ROWS.small

  const tools = (
    <>
      <Button style={tool === 'pencil' ? active : undefined} onClick={() => setMouse('pencil')}>{compact ? ' Pencil ' : ' Pencil (B) '}</Button>
      <Button style={tool === 'arrow' ? active : undefined} onClick={() => setMouse('arrow')}>{compact ? ' Arrow ' : ' Arrow (V) '}</Button>
    </>
  )

  const drumName = drums?.[drum]?.name ?? ''
  const presetPicker = <Dropdown width={15} items={presetItems} value={pattern.preset ?? ''} placeholder="Own sound" onChange={setPreset} />
  const saveButton = !compact && <SaveButton disabled={loading} saving={props.saving} />
  // These are in a tab or in a window, so they are told how much room there is.
  const synthPlates = (width: number, height: number, knobs: number) => instrument && (
    <SynthPanel instrument={instrument} preset={preset} room={width} rows={height} knobRows={knobs} onChange={setSound} />
  )
  const effectPlates = (width: number, height: number, knobs?: number) => (
    <EffectControls
      bpm={bpm} echo={pattern.echo} reverb={pattern.reverb} cuts={stem} room={width} rows={height} knobs={knobs}
      kit={isDrums ? { pattern, drum, onSend: (kind, amount) => change(setDrumSend(pattern, drum, { [kind]: amount }), `send-${kind}-${drum}`) } : undefined}
      onEcho={(echo, setting) => change({ ...pattern, echo }, `echo-${setting}`)} onReverb={(reverb, setting) => change({ ...pattern, reverb }, `reverb-${setting}`)}
      onCuts={props.onCuts} onShare={props.onShare}
    />
  )
  const synthView = (width: number, height: number, knobs: number) => (
    <>
      <Row gap={1}>
        {presetPicker}
        {!isDrums && <Button onClick={() => setCutting(`tone-${drags.current++}`)}>{compact ? 'Own...' : 'Own sound...'}</Button>}
        <Spacer />
        {resetButtons(resetTo(resetInstrument(pattern, drum)), resetTo(resetInstrument(pattern)))}
        {saveButton}
      </Row>
      {synthPlates(width, height - 1, knobs)}
    </>
  )
  const effectsView = (width: number, height: number) => (
    <>
      <Row gap={1}>
        <Spacer />
        {resetButtons(resetTo(resetEffects(pattern, drum)), resetAllEffects)}
        {saveButton}
      </Row>
      {effectPlates(width, height - 1)}
    </>
  )
  /** All about one drum, but for what is in a window. */
  const drumView = (width: number, height: number) => {
    if (isApart.synth) return effectsView(width, height)
    if (isApart.effects) return synthView(width, height, knobRows)
    return (
      <>
        <Row gap={1}>
          {presetPicker}
          <Spacer />
          {resetButtons(resetTo(resetEffects(resetInstrument(pattern, drum), drum)), resetTo(resetInstrument(pattern)) === null ? resetAllEffects : () => {
            change(resetEffects(resetInstrument(pattern)))
            if (hasCuts) props.onCuts({ lowCut: FILTER_HERTZ.min, highCut: FILTER_HERTZ.max })
          })}
          {saveButton}
        </Row>
        <Scroll height={height - 1}>
          {synthPlates(width - 1, Infinity, knobRows)}
          {effectPlates(width - 1, Infinity, knobRows)}
        </Scroll>
      </>
    )
  }
  const keysView = (height: number) => (
    <>
      <Piano piano={piano} rows={height - 1} isKit={isDrums} nameOf={(key) => pianoName(key, piano.start, drums?.length ?? null, nameOfPitch)} />
      <Row gap={1}>
        <Button style={isRecording ? active : undefined} onClick={() => setRecording(!isRecording)}>{isRecording ? ' ● Recording (R) ' : ' ○ Record (R) '}</Button>
        <Checkbox value={clicks === 'on'} onChange={(next) => setClicks(next ? 'on' : 'off')}>click</Checkbox>
        <Checkbox value={counts === 'on'} onChange={(next) => setCounts(next ? 'on' : 'off')}>count-in</Checkbox>
        <Label>{keysHint()}</Label>
      </Row>
    </>
  )
  const grid = (
    <NoteGrid
      {...(isDrums ? { labelCols: 0 } : {})} rows={shown} notes={seenNotes} from={from} to={to} cell={cell} stepsPerBeat={stepsPerBeat} stepsPerBar={perBar} isDrums={isDrums}
      onPress={press} onDrag={move} onRelease={release} onScroll={scroll} onScrollAcross={(by) => span.scrollTo(from + by * snap)} onStretch={stretch}
      ghost={ghost ?? undefined} chosen={chosen} box={box} onHover={holdGhostAt} tipOf={noteTip}
    />
  )

  const last = Math.floor((to - 1) / perBar) + 1
  const first = Math.floor(from / perBar) + 1
  const where = first === last ? `bar ${first} of ${bars}` : `bars ${first}-${last} of ${bars}`

  return (
    <BeforeTurn value={split}>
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
            onChange={change} onShow={span.show}
            onHear={(pitches, length) => pattern.instrument && onTry(pattern.instrument, pitches, secondsOf(length))}
          />
        </Panel>
      )}
      <Timeline
        title={isDrums ? 'Hits' : 'Notes'} left={head} span={span} cell={cell} beatsPerBar={beatsPerBar} stepsPerBeat={stepsPerBeat}
        playing={playing} {...props.transport} isHeld={() => drag.current !== null || hold !== null || isPasting}
      >
        {drums ? <Row><DrumHeads
          rows={shown} drums={drums} selected={drum} solo={props.drumSolo} compact={compact} levelOf={(one) => (playing ? drumLevel(stem.id, one, bench) : 0)}
          onSelect={(one) => {
            setDrum(one)
            setTab('sound')
          }}
          onMute={(one) => change(setDrumMuted(pattern, one, !drums[one]?.muted))} onSolo={props.onDrumSolo}
        />{grid}</Row> : grid}
      </Timeline>
      <Below>
        <Row gap={1}>
          {!compact && tools}
          <Button disabled={!span.canBack} onClick={span.back}> ◄ </Button>
          <Label>{where}</Label>
          <Button disabled={!span.canForward} onClick={span.forward}> ► </Button>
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
            <Fader
              name={EFFECT_ITEMS[effect].label} width={compact ? 16 : 22} isTyped={false} min={0} max={1} step={0.01} value={effectAt(effect)} format={(at) => EFFECT_ITEMS[effect].format(effectFromSlider(effect, at, effectSteps))}
              onChange={(at) => slideEffect(effect, at)}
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
      {tabs.length > 0 && (
        <Panel width="fill">
          <Tabs value={tab as string} onChange={(next) => {
            setTab(next)
            if (!isApart.keys) setRecording(false)
          }} width="fill" height={tabRows}>
            {[
              ...(tabs.includes('sound') ? [<Tab key="sound" id="sound" label={isDrums ? ` ${drumName} ` : ' Sound '}>{isDrums ? drumView(inside, tabRows - TAB_HEAD + 1) : synthView(inside, tabRows - TAB_HEAD + 1, knobRows)}</Tab>] : []),
              ...(tabs.includes('effects') ? [<Tab key="effects" id="effects" label=" Effects ">{effectsView(inside, tabRows - TAB_HEAD + 1)}</Tab>] : []),
              ...(tabs.includes('keys') ? [<Tab key="keys" id="keys" label=" Keys ">{keysView(tabRows - 2)}</Tab>] : []),
            ]}
          </Tabs>
        </Panel>
      )}
      <StudioWindow id="synth" about={isDrums ? drumName : stemLabel(stem)}>{(at) => synthView(at.cols, at.rows, synthRows(at.cols, KNOB_ROWS.big) < at.rows ? KNOB_ROWS.big : KNOB_ROWS.small)}</StudioWindow>
      <StudioWindow id="effects" about={isDrums ? drumName : stemLabel(stem)}>{(at) => effectsView(at.cols, at.rows)}</StudioWindow>
      <StudioWindow id="keyboard" about={stemLabel(stem)}>{(at) => keysView(at.rows)}</StudioWindow>
      {cutting && pattern.instrument && (
        // All that is changed in there is undone together.
        <BeforeTurn value={null}>
          <ToneDialog
            sounds={props.sounds} onLoad={props.onLoad} tone={pattern.instrument.tone} onChange={setTone} onHear={hearTone} onUse={() => setCutting(null)}
            onCancel={() => {
              cancel(cutting)
              setCutting(null)
            }}
          />
        </BeforeTurn>
      )}
    </BeforeTurn>
  )
}
