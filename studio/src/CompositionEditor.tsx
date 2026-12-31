// The screen where stems are put together into one loop: a row for each stem, a column for each bar.
import { useMemo, useRef, useState } from 'react'
import type { ListItem } from 'atomic-tui'
import { Button, Column, Dropdown, Label, Row, Slider, Spacer, TextField, useGrid, useShortcut } from 'atomic-tui/react'
import {
  COMPOSITION_BARS_MAX, isHeard, setCompositionBars, setHeard, setTrackVolume, usedStems, type Composition,
} from '../../src/synth/index.ts'
import { Panel } from './frames.ts'
import { stemLabel, stemSource, type Bench, type BenchStem } from './bench.ts'
import { NoteGrid, type GridRow, type GridSpot } from './NoteGrid.ts'
import { percent } from './sound.ts'
import { Below, Timeline, TIMELINE_HINT } from './Timeline.tsx'
import type { Transport } from './useBench.ts'
import { useHistory } from './useHistory.ts'

const BARS = [1, 2, 4, 8, 12, 16, 24, 32, 48, COMPOSITION_BARS_MAX]
/** Bars are shown in groups of this many, as most music is. */
const GROUP = 4
const CELL = { min: 2, max: 7 }
const ROOMY_COLS = 100

interface CompositionEditorProps {
  bench: Bench
  stem: BenchStem
  composition: Composition
  playing: boolean
  loading: boolean
  onChange(composition: Composition): void
  onRename(name: string): void
  onPlay(): void
  transport: Transport
  onSave(): void
  onDone(): void
}

/** What the pressed mouse button is doing. */
interface Drag {
  row: number
  bar: number
  heard: boolean
  group: string
}

export function CompositionEditor(props: CompositionEditorProps) {
  const { bench, stem, composition, playing, loading } = props
  const { bars } = composition
  const { cols } = useGrid()
  const compact = cols < ROOMY_COLS
  const { change, undo, canUndo } = useHistory(composition, props.onChange)
  const [page, setPage] = useState(0)
  const drag = useRef<Drag | null>(null)
  const drags = useRef(0)
  useShortcut('Ctrl+Z', undo, { enabled: canUndo })

  const stems = useMemo(() => bench.stems.filter((one) => !one.composition), [bench.stems])
  const labelCols = compact ? 13 : 22
  const sliderCols = compact ? 14 : 22
  const room = cols - labelCols - sliderCols - 16
  const cell = Math.max(CELL.min, Math.min(CELL.max, Math.floor(room / bars)))
  const perPage = Math.min(bars, Math.max(GROUP, Math.floor(room / cell / GROUP) * GROUP))
  const pages = Math.ceil(bars / perPage)
  const shownPage = Math.min(page, pages - 1)
  const from = shownPage * perPage
  const to = Math.min(bars, from + perPage)

  const rows = useMemo<GridRow[]>(() => stems.map((one, pitch) => ({ pitch, label: stemLabel(one), isRoot: false })), [stems])
  const blocks = useMemo(
    () => stems.flatMap(({ id }, pitch) =>
      (composition.tracks.find(({ stem: of }) => of === id)?.bars ?? []).map((step) => ({ step, length: 1, pitch, volume: 1 }))),
    [stems, composition],
  )
  const trackOf = (one: BenchStem) => ({ stem: one.id, volume: composition.tracks.find(({ stem: of }) => of === one.id)?.volume ?? one.volume })

  const press = ({ step, pitch }: GridSpot) => {
    const one = stems[pitch]
    if (!one) return
    const now: Drag = { row: pitch, bar: step, heard: !isHeard(composition, one.id, step), group: `drag-${drags.current++}` }
    drag.current = now
    change(setHeard(composition, trackOf(one), step, step, now.heard), now.group)
  }
  const move = ({ step }: GridSpot) => {
    const now = drag.current
    const one = now && stems[now.row]
    if (!one) return
    // All bars on the way, also those a fast mouse has skipped.
    change(setHeard(composition, trackOf(one), now.bar, step, now.heard), now.group)
    drag.current = { ...now, bar: step }
  }

  const barItems = useMemo<ListItem[]>(
    () => [...new Set([...BARS, bars])].sort((a, b) => a - b).map((count) => ({ id: `${count}`, label: `${count}` })),
    [bars],
  )
  // Every bar has its number where that fits.
  const every = cell > `${to}`.length ? 1 : GROUP
  const numbers = Array.from({ length: Math.ceil((to - from) / every) }, (_, i) => `${from + i * every + 1}`.padEnd(every * cell)).join('')
  const isEmpty = blocks.length === 0
  const waiting = stems.filter(({ id, plays }) => plays !== 'always' && plays !== 'never' && usedStems(composition).includes(id))

  return (
    <>
      <Panel title="Composition">
        <Row gap={compact ? 1 : 2}>
          <Button shortcut="p" onClick={props.onPlay}>{playing ? ' ■ Stop (P) ' : ' ► Play (P) '}</Button>
          <TextField width={compact ? 14 : 24} maxLength={60} placeholder={stemSource(stem)} value={stem.name} onChange={props.onRename} />
          <Label>Bars</Label>
          <Dropdown width={7} items={barItems} value={`${bars}`} onChange={(id) => change(setCompositionBars(composition, Number(id)))} />
          <Spacer />
          {!compact && <Button disabled={loading || isEmpty} onClick={props.onSave}> Save as ogg </Button>}
          <Button onClick={props.onDone}> Done </Button>
        </Row>
      </Panel>
      <Timeline
        title={compact ? 'Stems' : 'Stems and bars'} left={labelCols} from={from} to={to} cell={cell} beatsPerBar={bench.beatsPerBar}
        stepsPerBeat={1 / bench.beatsPerBar} total={bars} playing={playing} {...props.transport} onShow={(at) => setPage(Math.floor(at / perPage))} isHeld={() => drag.current !== null}
      >
        <Row>
          <Label width={labelCols}>Bar</Label>
          <Label>{numbers}</Label>
        </Row>
        <Row gap={1}>
          <NoteGrid
            rows={rows} notes={blocks} from={from} to={to} cell={cell} stepsPerBeat={1} stepsPerBar={GROUP} labelCols={labelCols} isDrums
            onPress={press} onDrag={move} onRelease={() => (drag.current = null)}
          />
          <Column>
            {stems.map((one) => {
              const track = trackOf(one)
              const isFull = Array.from({ length: bars }, (_, bar) => bar).every((bar) => isHeard(composition, one.id, bar))
              return (
                <Row key={one.id} gap={1}>
                  <Button width={6} onClick={() => change(setHeard(composition, track, 0, bars - 1, !isFull))}>{isFull ? 'none' : 'all'}</Button>
                  <Slider
                    width={sliderCols} min={0} max={1} step={0.05} value={track.volume} format={percent}
                    onChange={(volume) => change(setTrackVolume(composition, one.id, volume), `volume-${one.id}`)}
                  />
                </Row>
              )
            })}
          </Column>
        </Row>
      </Timeline>
      <Below>
        <Row gap={1}>
          <Button disabled={shownPage === 0} onClick={() => setPage(shownPage - 1)}> ◄ </Button>
          <Label>{`bars ${from + 1}-${to} of ${bars}`}</Label>
          <Button disabled={shownPage >= pages - 1} onClick={() => setPage(shownPage + 1)}> ► </Button>
          <Button disabled={!canUndo} onClick={undo}> Undo </Button>
          <Button disabled={isEmpty} onClick={() => change({ ...composition, tracks: composition.tracks.map((track) => ({ ...track, bars: [] })) })}> Clear </Button>
          {compact && <Button disabled={loading || isEmpty} onClick={props.onSave}> Save </Button>}
        </Row>
        <Label>Click or drag over the bars where a stem is to play.</Label>
        <Label>{compact ? 'Changes to a stem are heard here too.' : 'It plays the stems themselves, so what you change in one of them, its notes or effects, is heard here too.'}</Label>
        {waiting.length > 0 && (
          <Label>
            {`Only in its area: ${waiting.map((one) => `${stemLabel(one)} (area ${one.plays})`).join(', ')}.${compact ? '' : ' Here you hear everything.'}`}
          </Label>
        )}
        <Label>{TIMELINE_HINT}</Label>
      </Below>
    </>
  )
}
