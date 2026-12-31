// Builds a progression: choose a place in the loop, then a chord for it. The next place is chosen by itself.
import { useMemo, useState } from 'react'
import type { ListItem } from 'atomic-tui'
import { Button, Dropdown, Label, Row, useTheme } from 'atomic-tui/react'
import type { Grid } from '../../src/index.ts'
import {
  chordAt, chordCount, chordName, chordPitches, fillChords, patternSteps, PRESETS, progressionsFor, setChord, startChords, writeChords, type Chord,
  type ChordKind, type ChordStyle, type Pattern,
} from '../../src/synth/index.ts'
import { GRID_LABEL } from './NoteGrid.ts'

const KIND_ITEMS: ListItem[] = [
  { id: 'triad', label: 'plain' },
  { id: 'seventh', label: 'rich (7)' },
  { id: 'sus2', label: 'airy (sus2)' },
  { id: 'sus4', label: 'tense (sus4)' },
  { id: 'fifth', label: 'bare (5)' },
]
const STYLE_ITEMS: ListItem[] = [
  { id: 'held', label: 'held' },
  { id: 'beats', label: 'on the beat' },
  { id: 'up', label: 'one by one' },
  { id: 'up-down', label: 'up and down' },
]
const OCTAVE = 12
const CENTER = { min: 24, max: 96 }

interface ChordBarProps {
  pattern: Pattern
  grid: Grid
  /** The steps shown in the grid below. */
  from: number
  to: number
  cell: number
  playing: number | null
  compact: boolean
  onChange(pattern: Pattern): void
  /** Shows the part of the loop with this step. */
  onShow(step: number): void
  onHear(pitches: readonly number[], length: number): void
}

export function ChordBar({ pattern, grid, from, to, cell, playing, compact, onChange, onShow, onHear }: ChordBarProps) {
  const { colors } = useTheme()
  const chosen = useMemo(() => ({ background: colors.accent, text: colors.accentText, hoverBg: colors.accent, pressedBg: colors.accent }), [colors])
  const sounding = useMemo(() => ({ background: colors.pressed }), [colors])
  const total = patternSteps(pattern, grid)
  const perBar = grid.beatsPerBar * pattern.stepsPerBeat
  const chords = pattern.chords ?? startChords(PRESETS.find(({ id }) => id === pattern.preset)?.low ?? 48)
  const [length, setLength] = useState(() => chords.placed[0]?.length ?? perBar)
  const [picked, setPicked] = useState(0)
  const [kind, setKind] = useState<ChordKind>(chords.placed[0]?.kind ?? 'triad')

  // Other steps per beat or a shorter loop can leave these behind.
  const size = Math.max(1, Math.min(length, total))
  const place = Math.min(Math.floor(picked / size) * size, Math.floor((total - 1) / size) * size)
  const lengthItems = useMemo<ListItem[]>(() => {
    const beat = pattern.stepsPerBeat
    const named = [
      { steps: beat, label: '1 beat' }, { steps: 2 * beat, label: '2 beats' }, { steps: perBar, label: '1 bar' }, { steps: 2 * perBar, label: '2 bars' },
    ].filter(({ steps }, i, all) => steps <= total && all.findIndex((one) => one.steps === steps) === i)
    const all = named.some(({ steps }) => steps === size) ? named : [...named, { steps: size, label: `${size} steps` }]
    return all.map(({ steps, label }) => ({ id: `${steps}`, label }))
  }, [pattern.stepsPerBeat, perBar, total, size])
  const progressions = progressionsFor(pattern.scale)
  const progressionItems = useMemo<ListItem[]>(() => progressions.map(({ name }) => ({ id: name, label: name })), [progressions])

  /** The pitches that were written for a chord, to hear just those. */
  const hear = (next: Pattern, step: number) => {
    const chord = chordAt(next, step)
    if (!chord) return
    const written = next.notes.filter((note) => note.chord && note.step >= chord.step && note.step < chord.step + chord.length).map(({ pitch }) => pitch)
    onHear(written.length > 0 ? [...new Set(written)] : chordPitches(next, chord, chords.center), Math.min(chord.length, perBar))
  }
  const put = (chord: Chord | null) => {
    const next = setChord(pattern, chords, { step: place, length: Math.min(size, total - place) }, chord)
    onChange(next)
    hear(next, place)
    const after = place + size
    if (after >= total) return
    setPicked(after)
    onShow(after)
  }
  const move = (by: number) => onChange(writeChords({ ...pattern, chords }, { center: chords.center + by }))

  const places: { step: number; end: number }[] = []
  for (let step = Math.floor(from / size) * size; step < to; step += size) places.push({ step, end: Math.min(step + size, total) })

  return (
    <>
      <Row>
        <Label width={GRID_LABEL}>Chords</Label>
        {places.map(({ step, end }) => {
          const chord = chordAt(pattern, step)
          const isPlaying = playing !== null && playing >= step && playing < end
          return (
            <Button
              key={step} width={(Math.min(end, to) - Math.max(step, from)) * cell} style={step === place ? chosen : isPlaying ? sounding : undefined}
              onClick={() => {
                setPicked(step)
                hear(pattern, step)
              }}
            >
              {chord ? chordName(pattern, chord) : '-'}
            </Button>
          )
        })}
      </Row>
      <Row gap={compact ? 0 : 1}>
        {!compact && <Label width={GRID_LABEL - 1}>Put here</Label>}
        {Array.from({ length: chordCount(pattern.scale) }, (_, degree) => (
          <Button key={degree} shortcut={`${degree + 1}`} onClick={() => put({ degree, kind })}>
            {compact ? chordName(pattern, { degree, kind }) : `${degree + 1}: ${chordName(pattern, { degree, kind })}`}
          </Button>
        ))}
        <Button shortcut="0" onClick={() => put(null)}>{compact ? '-' : '0: none'}</Button>
      </Row>
      <Row gap={1}>
        <Dropdown width={15} items={KIND_ITEMS} value={kind} onChange={(id) => setKind(id as ChordKind)} />
        <Dropdown
          width={15} items={STYLE_ITEMS} value={chords.style} onChange={(id) => onChange(writeChords({ ...pattern, chords }, { style: id as ChordStyle }))}
        />
        <Dropdown width={11} items={lengthItems} value={`${size}`} onChange={(id) => setLength(Number(id))} />
        <Dropdown
          width={compact ? 11 : 20} items={progressionItems} value="" placeholder={compact ? 'Fill...' : 'Fill the loop...'}
          onChange={(id) => {
            const progression = progressions.find(({ name }) => name === id)
            if (progression) onChange(fillChords(pattern, chords, progression, kind, size, grid))
          }}
        />
        {!compact && <Button disabled={chords.center + OCTAVE > CENTER.max} onClick={() => move(OCTAVE)}>▲ Chords</Button>}
        {!compact && <Button disabled={chords.center - OCTAVE < CENTER.min} onClick={() => move(-OCTAVE)}>▼ Chords</Button>}
      </Row>
    </>
  )
}
