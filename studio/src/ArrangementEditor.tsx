// The screen where stems are put together into one loop: a row for each stem, a column for each bar.
import { useMemo, useRef } from 'react'
import type { ListItem } from 'atomic-tui'
import { Button, Column, Dropdown, Label, Row, Spacer, TextField, useShortcut } from 'atomic-tui/react'
import {
  ARRANGEMENT_BARS_MAX, isHeard, setArrangementBars, setHeard, setTrackVolume, usedStems, type Arrangement,
} from '../../src/synth/index.ts'
import { Panel } from './frames.ts'
import { assetOf, cutsFrom, isCut, isInArea, isOutOfArea, playsLabel, stemLabel, stemSource, type Bench, type BenchStem } from './bench.ts'
import { usePlayKeys } from './keys.ts'
import { NoteGrid, type GridRow, type GridSpot } from './NoteGrid.ts'
import { SaveButton, type Saving } from './SaveButton.tsx'
import { percent } from './sound.ts'
import { BeforeTurn, Fader } from './Turnable.tsx'
import { Below, Timeline, TIMELINE_HINT } from './Timeline.tsx'
import type { Transport } from './useBench.ts'
import { useHistory } from './useHistory.ts'
import { useSpan } from './useSpan.ts'
import { useRoom } from './windows.tsx'

const BARS = [1, 2, 4, 8, 12, 16, 24, 32, 48, ARRANGEMENT_BARS_MAX]
/** Bars are shown in groups of this many, as most music is. */
const GROUP = 4
const CELL = { min: 2, max: 7 }
const ROOMY_COLS = 100

interface ArrangementEditorProps {
  bench: Bench
  stem: BenchStem
  arrangement: Arrangement
  playing: boolean
  loading: boolean
  onChange(arrangement: Arrangement): void
  onRename(name: string): void
  onPlay(): void
  transport: Transport
  saving: Saving
  /** A stem's name was clicked: the windows are about that one then. */
  onSelect(id: string): void
  onDone(): void
}

/** What the pressed mouse button is doing. */
interface Drag {
  row: number
  bar: number
  heard: boolean
  group: string
}

export function ArrangementEditor(props: ArrangementEditorProps) {
  const { bench, stem, arrangement, playing, loading } = props
  const { bars } = arrangement
  const { cols } = useRoom()
  const compact = cols < ROOMY_COLS
  const { change, undo, split, canUndo } = useHistory(arrangement, props.onChange)
  const drag = useRef<Drag | null>(null)
  const drags = useRef(0)
  useShortcut('Ctrl+Z', undo, { enabled: canUndo })
  usePlayKeys(props.onPlay)

  // A recording that loops are cut out of is only what those are made of, so it would be in the way.
  const stems = useMemo(() => {
    const isOnlySource = (one: BenchStem) => one.plays === 'never' && !isCut(one) && cutsFrom(bench, assetOf(one)).length > 0 && !usedStems(arrangement).includes(one.id)
    return bench.stems.filter((one) => !one.arrangement && !isOnlySource(one))
  }, [bench, arrangement])
  const labelCols = compact ? 13 : 22
  const sliderCols = compact ? 14 : 22
  const room = cols - labelCols - sliderCols - 16
  const cell = Math.max(CELL.min, Math.min(CELL.max, Math.floor(room / bars)))
  const perPage = Math.min(bars, Math.max(GROUP, Math.floor(room / cell / GROUP) * GROUP))
  const span = useSpan(bars, perPage, 1)
  const { from, to } = span

  const rows = useMemo<GridRow[]>(() => stems.map((one, pitch) => ({ pitch, label: stemLabel(one), isRoot: false })), [stems])
  const blocks = useMemo(
    () => stems.flatMap(({ id }, pitch) =>
      (arrangement.tracks.find(({ stem: of }) => of === id)?.bars ?? []).map((step) => ({ step, length: 1, pitch, volume: 1 }))),
    [stems, arrangement],
  )
  const trackOf = (one: BenchStem) => ({ stem: one.id, volume: arrangement.tracks.find(({ stem: of }) => of === one.id)?.volume ?? one.volume })

  const press = ({ step, pitch }: GridSpot) => {
    const one = stems[pitch]
    if (!one) return
    const now: Drag = { row: pitch, bar: step, heard: !isHeard(arrangement, one.id, step), group: `drag-${drags.current++}` }
    drag.current = now
    change(setHeard(arrangement, trackOf(one), step, step, now.heard), now.group)
  }
  const move = ({ step }: GridSpot) => {
    const now = drag.current
    const one = now && stems[now.row]
    if (!one) return
    // All bars on the way, also those a fast mouse has skipped.
    change(setHeard(arrangement, trackOf(one), now.bar, step, now.heard), now.group)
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
  const used = stems.filter(({ id }) => usedStems(arrangement).includes(id))
  const waiting = used.filter(({ plays }) => isInArea(plays) || isOutOfArea(plays))
  const silent = used.filter(({ plays }) => plays === 'never')

  return (
    <BeforeTurn value={split}>
      <Panel title="Arrangement">
        <Row gap={compact ? 1 : 2}>
          <Button onClick={props.onPlay}>{playing ? ' ■ Stop (Space) ' : ' ► Play (Space) '}</Button>
          <TextField width={compact ? 14 : 24} maxLength={60} placeholder={stemSource(stem)} value={stem.name} onChange={props.onRename} />
          <Label>Bars</Label>
          <Dropdown width={7} items={barItems} value={`${bars}`} onChange={(id) => change(setArrangementBars(arrangement, Number(id)))} />
          <Spacer />
          {!compact && <SaveButton disabled={loading || isEmpty} saving={props.saving} />}
          <Button onClick={props.onDone}> Done </Button>
        </Row>
      </Panel>
      <Timeline
        title={compact ? 'Stems' : 'Stems and bars'} left={labelCols} span={span} cell={cell} beatsPerBar={bench.beatsPerBar}
        stepsPerBeat={1 / bench.beatsPerBar} playing={playing} {...props.transport} isHeld={() => drag.current !== null}
      >
        <Row>
          <Label width={labelCols}>Bar</Label>
          <Label>{numbers}</Label>
        </Row>
        <Row gap={1}>
          <NoteGrid
            rows={rows} notes={blocks} from={from} to={to} cell={cell} stepsPerBeat={1} stepsPerBar={GROUP} labelCols={labelCols} isDrums onLabel={(row) => stems[row] && props.onSelect(stems[row].id)}
            onPress={press} onDrag={move} onRelease={() => (drag.current = null)} onScrollAcross={(by) => span.scrollTo(from + by)}
          />
          <Column>
            {stems.map((one) => {
              const track = trackOf(one)
              const isFull = Array.from({ length: bars }, (_, bar) => bar).every((bar) => isHeard(arrangement, one.id, bar))
              return (
                <Row key={one.id} gap={1}>
                  <Button width={6} onClick={() => change(setHeard(arrangement, track, 0, bars - 1, !isFull))}>{isFull ? 'none' : 'all'}</Button>
                  <Fader
                    name={`Volume of ${stemLabel(one)}`} width={sliderCols - 5} valueWidth={4} min={0} max={1} step={0.01} value={track.volume} format={percent} start={one.volume}
                    onChange={(volume) => change(setTrackVolume(arrangement, one.id, volume), `volume-${one.id}`)}
                  />
                </Row>
              )
            })}
          </Column>
        </Row>
      </Timeline>
      <Below>
        <Row gap={1}>
          <Button disabled={!span.canBack} onClick={span.back}> ◄ </Button>
          <Label>{`bars ${from + 1}-${to} of ${bars}`}</Label>
          <Button disabled={!span.canForward} onClick={span.forward}> ► </Button>
          <Button disabled={!canUndo} onClick={undo}> Undo </Button>
          <Button disabled={isEmpty} onClick={() => change({ ...arrangement, tracks: arrangement.tracks.map((track) => ({ ...track, bars: [] })) })}> Clear </Button>
          {compact && <SaveButton disabled={loading || isEmpty} saving={props.saving} />}
        </Row>
        <Label>Click or drag over the bars where a stem is to play.</Label>
        <Label>{compact ? 'Changes to a stem are heard here too.' : 'It plays the stems themselves, so what you change in one of them, its notes or effects, is heard here too.'}</Label>
        {waiting.length > 0 && (
          <Label>
            {`Depends on the area: ${waiting.map((one) => `${stemLabel(one)} (${playsLabel(one.plays)})`).join(', ')}.${compact ? '' : ' Here you hear it anyway.'}`}
          </Label>
        )}
        {silent.length > 0 && <Label>{`Set to never play, so silent here too: ${silent.map(stemLabel).join(', ')}.`}</Label>}
        <Label>{TIMELINE_HINT}</Label>
      </Below>
    </BeforeTurn>
  )
}
