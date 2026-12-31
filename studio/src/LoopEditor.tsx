// The screen where a loop is made: its notes in a grid, and how they sound.
import { useMemo, useRef, useState } from 'react'
import type { ListItem } from 'atomic-tui'
import {
  Button, Checkbox, Column, Dropdown, Label, RadioGroup, Row, Slider, Spacer, TextField, useGrid, useShortcut,
} from 'atomic-tui/react'
import {
  changeInstrument, chordAt, chordName, copyNotes, isInScale, noteAt, NOTE_EFFECT_KINDS, NOTE_EFFECTS, NOTE_NAMES, pasteNotes, PATTERN_BARS_MAX, patternSteps, PITCH_MAX, pitchName, placeClip, PRESETS, putNote, removeNote, setBars,
  setKey, setNoteEffect, setStepsPerBeat, STEPS_PER_BEAT, stepsBetween, withPreset, type Clip, type ClipPlace, type Instrument, type Note, type NoteEffectKind, type Pattern, type ScaleId, type Tone,
} from '../../src/synth/index.ts'
import { Panel } from './frames.ts'
import { stemLabel, stemSource, type Bench, type BenchStem } from './bench.ts'
import { ChordBar } from './ChordBar.tsx'
import { EnvelopeShape } from './EnvelopeShape.ts'
import { InstrumentDialog } from './InstrumentDialog.tsx'
import { EFFECT_ITEMS, effectFromSlider, effectText, effectToSlider } from './noteEffectItems.ts'
import { GRID_LABEL, NoteGrid, type GridRow, type GridSpot } from './NoteGrid.ts'
import { ENVELOPES, fromSlider, percent, presetInstrument, SOFT, time, toSlider, withLength } from './sound.ts'
import { ToneDialog, type Source } from './ToneDialog.tsx'
import { Below, Timeline, TIMELINE_HINT } from './Timeline.tsx'
import { useStep, type Transport } from './useBench.ts'
import { useHistory } from './useHistory.ts'

const OCTAVE = 12
/** The most columns for one step: wider ones are harder to read. */
const CELL_MAX = 4
/** More pitches than these at once, some three octaves, are hard to find one's way in. */
const ROWS_MAX = 24

const BRIGHTNESS = { key: 'cutoff', byRatio: true } as const
const LENGTH = { key: 'decay', byRatio: true } as const

const SCALE_ITEMS: ListItem[] = [
  { id: 'minor-pentatonic', label: 'minor, 5 notes' },
  { id: 'major-pentatonic', label: 'major, 5 notes' },
  { id: 'minor', label: 'minor: sad' },
  { id: 'major', label: 'major: happy' },
  { id: 'dorian', label: 'dorian: folk' },
  { id: 'phrygian', label: 'phrygian: dark' },
  { id: 'harmonic-minor', label: 'harmonic minor' },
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

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** The rows from low to high. A note outside the scale has its row too, or it would be heard but not seen. */
function rowsOf(pattern: Pattern, all: boolean, more: readonly Note[] = []): GridRow[] {
  // The first drum is at the bottom, as the lowest.
  if (pattern.drums) return pattern.drums.map(({ name }, pitch) => ({ pitch, label: name, isRoot: false }))
  const used = new Set([...pattern.notes, ...more].map(({ pitch }) => pitch))
  return Array.from({ length: PITCH_MAX + 1 }, (_, pitch) => pitch)
    .filter((pitch) => all || isInScale(pattern, pitch) || used.has(pitch))
    .map((pitch) => ({ pitch, label: pitchName(pitch), isRoot: pitch % OCTAVE === pattern.root }))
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

/** What was copied last. It outlives the editor, so that it can go into another loop. */
let clipboard: Clip | null = null

export interface LoopEditorProps {
  bench: Bench
  stem: BenchStem
  pattern: Pattern
  playing: boolean
  loading: boolean
  withOthers: boolean
  onWithOthers(value: boolean): void
  onChange(pattern: Pattern): void
  onRename(name: string): void
  onPlay(): void
  transport: Transport
  onSave(): void
  onDone(): void
  onTry(instrument: Instrument, pitches: readonly number[], seconds: number): void
  /** One of its notes, with the effect that has. */
  onTryNote(pattern: Pattern, note: Note): void
  /** The stems a tone can be cut from. */
  sounds: readonly { id: string; name: string }[]
  onLoad(from: string | File): Promise<Source>
  /** Begins with choosing a sound for the tone. */
  startWithTone: boolean
}

export function LoopEditor(props: LoopEditorProps) {
  const { bench, stem, pattern, playing, loading, onTry } = props
  const { bpm, beatsPerBar } = bench
  const { cols, rows: screenRows } = useGrid()
  const { change, undo, canUndo } = useHistory(pattern, props.onChange)
  const step = useStep(pattern, beatsPerBar)
  const [low, setLow] = useState(() => firstLow(pattern))
  const [all, setAll] = useState(false)
  const [page, setPage] = useState(0)
  const [drum, setDrum] = useState(0)
  const [more, setMore] = useState(false)
  const [cutting, setCutting] = useState(props.startWithTone)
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

  const canPaste = clip !== null && clip.isDrums === isDrums
  const ghost = useMemo(() => (clip && canPaste && ghostAt ? placeClip(pattern, clip, ghostAt, bench) : null), [pattern, clip, canPaste, ghostAt, bench])
  const isPasting = ghost !== null
  // Notes from another key can be on rows that aren't there yet.
  const rows = useMemo(() => rowsOf(pattern, all, isPasting && clip ? clip.notes : []), [pattern, all, isPasting, clip])
  const wide = cols >= WIDE_COLS
  const compact = cols < 100 || screenRows < 30
  const height = Math.min(rows.length, Math.max(ROWS_MAX, drums?.length ?? 0), Math.max(isDrums ? rows.length : 8, screenRows - (compact ? 22 : wide ? 22 : 27) - (mode === 'chords' ? 5 : 0)))
  const lowest = isDrums ? 0 : clamp(rows.findIndex(({ pitch }) => pitch >= low), 0, rows.length - height)
  const shown = useMemo(() => rows.slice(lowest, lowest + height).reverse(), [rows, lowest, height])
  const scroll = (by: number) => {
    const next = rows[clamp(lowest + by, 0, rows.length - height)]
    if (next && !isDrums) setLow(next.pitch)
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

  const { range, caret } = props.transport
  const marked = range && { from: Math.round(range.from * stepsPerBeat), to: Math.min(total, Math.round(range.to * stepsPerBeat)) }
  const canCopy = marked !== null && notes.some((note) => note.step >= marked.from && note.step < marked.to)
  const copy = () => {
    if (!marked || !canCopy) return
    clipboard = copyNotes(pattern, marked.from, marked.to)
    setClip(clipboard)
    nextPaste.current = marked.to
  }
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
    setGhostAt({ ...place, step: there.from })
    setPage(Math.floor(there.from / perPage))
    const lowestNote = Math.min(...clip.notes.map(({ pitch }) => pitch))
    if (!isDrums && !shown.some(({ pitch }) => pitch === lowestNote)) setLow(lowestNote)
  }
  const placeGhost = () => {
    if (!clip || !ghost || !ghostAt) return
    change(pasteNotes(pattern, clip, ghostAt, bench))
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
  const setTone = (tone: Tone) => {
    setCutting(false)
    change(changeInstrument(pattern, { wave: 'own', tone }))
  }
  const setSound = (part: Partial<Instrument>, group: string) => change(changeInstrument(pattern, part, drum), `${group}-${drum}`)

  const width = compact ? 24 : 26
  const slider = (label: string, value: number, format: (value: number) => string, onSlide: (value: number) => void) => (
    <Row gap={1}>
      <Label width={11}>{label}</Label>
      <Slider width={compact ? 17 : width} min={0} max={1} step={0.02} value={value} format={format} onChange={onSlide} />
    </Row>
  )
  const envelope = instrument && (
    <Column width="fill" align="stretch">
      <EnvelopeShape width="fill" height={ENVELOPE_ROWS} envelope={instrument} onChange={(part) => setSound(part, 'envelope')} onRelease={hearSound} />
      <Label>
        {`in ${time(instrument.attack)}, fall ${time(instrument.decay)} to ${percent(instrument.sustain)}, out ${time(instrument.release)}`}
      </Label>
    </Column>
  )
  const last = Math.floor((to - 1) / perBar) + 1
  const first = Math.floor(from / perBar) + 1
  const where = first === last ? `bar ${first} of ${bars}` : `bars ${first}-${last} of ${bars}`

  return (
    <>
      <Panel title="Loop">
        <Row gap={compact ? 1 : 2}>
          <Button shortcut="p" onClick={props.onPlay}>{playing ? ' ■ Stop (P) ' : ' ► Play (P) '}</Button>
          <TextField width={compact ? 14 : 24} maxLength={60} placeholder={stemSource(stem)} value={stem.name} onChange={props.onRename} />
          <Checkbox value={props.withOthers} onChange={props.onWithOthers}>{compact ? 'with others' : 'with the other stems'}</Checkbox>
          <Spacer />
          <Button onClick={props.onDone}> Done </Button>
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
              {!compact && <Checkbox value={all} onChange={setAll}>show all twelve notes</Checkbox>}
            </>
          )}
        </Row>
        {compact && !isDrums && <RadioGroup direction="row" items={MODE_ITEMS} value={mode} onChange={(id) => setMode(id as 'notes' | 'chords')} />}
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
        playing={playing} {...props.transport} onShow={(at) => setPage(Math.floor(at / perPage))} isHeld={() => drag.current !== null || isPasting}
      >
        <NoteGrid
          rows={shown} notes={notes} from={from} to={to} cell={cell} stepsPerBeat={stepsPerBeat} stepsPerBar={perBar} isDrums={isDrums}
          onPress={press} onDrag={move} onRelease={release} onScroll={scroll} onStretch={stretch}
          ghost={ghost ?? undefined} onHover={holdGhostAt} tipOf={noteTip}
        />
      </Timeline>
      <Below>
        <Row gap={1}>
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
          {ghostPlace ? `${ghostPlace}. ${compact ? 'Click or Enter: place.' : 'Click to place it. Or move it with the arrow keys, and Enter. Esc: cancel.'}`
            : effect ? `Click a ${isDrums ? 'hit' : 'note'} to give it this effect, again to take it away.${compact ? '' : ` None: back to ${isDrums ? 'hits' : 'notes'}.`}`
            : isDrums ? 'Click to add or remove a hit. Shift+click makes it soft.' : `Click: add or remove. Drag: longer, higher, lower.${compact ? '' : ' Shift+click makes a note soft.'}`}
        </Label>
        <Row gap={1}>
          <Button disabled={!isPasting && !canCopy} onClick={isPasting ? () => setGhostAt(null) : copy}>{isPasting ? ' Cancel ' : ' Copy '}</Button>
          <Button disabled={!canPaste} onClick={isPasting ? placeGhost : paste}>{isPasting ? ' Place ' : ' Paste '}</Button>
          <Label>{canCopy && !isPasting ? 'Copy takes the marked part.' : !compact ? TIMELINE_HINT : isPasting ? 'Arrow keys move it. Esc: cancel.' : 'Top edge: click to play, drag to mark.'}</Label>
        </Row>
      </Below>
      <Panel title="Sound">
        <Row gap={1}>
          <Dropdown width={15} items={presetItems} value={pattern.preset ?? ''} placeholder="Own sound" onChange={setPreset} />
          {isDrums && <Dropdown width={13} items={drumItems} value={`${drum}`} onChange={(id) => setDrum(Number(id))} />}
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
          {!isDrums && <Button onClick={() => setCutting(true)}>{compact ? 'Own...' : 'Own sound...'}</Button>}
          <Spacer />
          <Button disabled={loading} onClick={props.onSave}>{compact ? ' Save ' : ' Save as ogg '}</Button>
        </Row>
        {instrument && (
          <Row gap={2}>
            <Column>
              {slider('Brightness', toSlider(BRIGHTNESS, instrument.cutoff), percent, (at) => setSound({ cutoff: fromSlider(BRIGHTNESS, at) }, 'cutoff'))}
              {slider('Length', toSlider(LENGTH, instrument.decay), percent, (at) =>
                setSound(withLength(instrument, presetInstrument(pattern, drum), fromSlider(LENGTH, at)), 'length'))}
              {slider('Wobble', Math.min(1, instrument.wobble), percent, (wobble) => setSound({ wobble }, 'wobble'))}
            </Column>
            <Column>
              {slider('Echo', pattern.echo, percent, (echo) => change({ ...pattern, echo }, 'echo'))}
              {slider('Reverb', pattern.reverb, percent, (reverb) => change({ ...pattern, reverb }, 'reverb'))}
            </Column>
            {wide && envelope}
          </Row>
        )}
        {!wide && envelope}
      </Panel>
      {cutting && pattern.instrument && (
        <ToneDialog
          sounds={props.sounds} onLoad={props.onLoad} onUse={setTone} onClose={() => setCutting(false)}
          onTry={(tone) => pattern.instrument && onTry({ ...pattern.instrument, wave: 'own', tone }, [notes[0]?.pitch ?? low + OCTAVE], 0.5)}
        />
      )}
      {instrument && <InstrumentDialog open={more} name={soundName} instrument={instrument} onChange={setSound} onClose={() => setMore(false)} />}
    </>
  )
}
