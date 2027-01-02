// The screen where loops are cut out of a recording. The file stays one, and every loop is a stem that plays a part of it.
import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import type { ListItem } from 'atomic-tui'
import { Button, Checkbox, Dropdown, Label, Row, Spacer, TextField, useShortcut } from 'atomic-tui/react'
import { barSeconds, beatSeconds, BPM_MAX, BPM_MIN, type BeatRange } from '../../src/index.ts'
import { findTempo, wholeBars } from '../../src/synth/index.ts'
import { AudioView } from './AudioView.tsx'
import { assetOf, cutsFrom, isCut, stemSource, type Bench, type BenchStem } from './bench.ts'
import { Panel } from './frames.ts'
import { usePlayKeys } from './keys.ts'
import { GRID_LABEL } from './NoteGrid.ts'
import { NumberField } from './NumberField.tsx'
import { Below, Timeline } from './Timeline.tsx'
import type { Source } from './ToneDialog.tsx'
import { Fader } from './Turnable.tsx'
import { setClick, type Cutting, type Transport } from './useBench.ts'
import { useSpan } from './useSpan.ts'
import { useRoom } from './windows.tsx'

/** How many bars are on the screen. */
const ZOOMS = [1, 2, 4, 8, 16, 32]
const START_ZOOM = 4
/** Everything around the picture: the menu, the frames, the buttons. */
const AROUND = 18
const PICTURE_ROWS = { min: 10, max: 40 }
const ROOMY_COLS = 100
/** A last bar with less than this in it isn't shown. */
const LEAST = 0.02

const seconds = (value: number) => `${value.toFixed(3)} s`
const inBars = (bars: number) => `${bars} ${bars === 1 ? 'bar' : 'bars'}`

interface AudioEditorProps {
  bench: Bench
  /** The file, or one of its loops, which is chosen then. */
  stem: BenchStem
  playing: boolean
  loading: boolean
  transport: Transport
  onPlay(): void
  onLoad(asset: string): Promise<Source>
  /** How the file is to be heard meanwhile. */
  onCutting(cutting: Cutting): void
  onBpm(bpm: number): void
  /** From a second on, so many bars. Returns the id of the new stem. */
  onCreate(from: number, bars: number): string
  onMove(id: string, from: number, bars: number): void
  onRename(id: string, name: string): void
  onRemove(id: string): void
  /** Asks where the loop of the whole file ends. Left out where the file isn't a stem itself. */
  onWhole?: (() => void) | undefined
  onDone(): void
}

/** How far into a bar a time is. */
function intoBar(time: number, bar: number): number {
  const into = ((time % bar) + bar) % bar
  return bar - into < 1e-4 ? 0 : into
}

export function AudioEditor(props: AudioEditorProps) {
  const { bench, stem, playing, loading, transport, onLoad } = props
  const { bpm, beatsPerBar } = bench
  const { range, caret } = transport
  const { cols, rows: screenRows } = useRoom()
  const compact = cols < ROOMY_COLS
  const asset = assetOf(stem)
  const cuts = useMemo(() => cutsFrom(bench, asset), [bench, asset])
  const [beat, bar] = [beatSeconds(bench), barSeconds(bench)]

  const [source, setSource] = useState<Source | null>(null)
  const [note, setNote] = useState('Loading...')
  const [pickedId, setPicked] = useState<string | null>(isCut(stem) ? stem.id : null)
  /** Where its bars begin, in seconds. The loops that are there already tell. */
  const [chosenFirst, setFirst] = useState(() => intoBar((isCut(stem) ? stem : cuts[0])?.from ?? 0, bar))
  const first = Math.min(chosenFirst, bar - 1e-3)
  const [zoom, setZoom] = useState(START_ZOOM)
  const [isClicking, setClicking] = useState(false)
  useEffect(() => {
    setClick(isClicking)
    return () => setClick(false)
  }, [isClicking])

  const duration = source ? source.samples.length / source.sampleRate : stem.duration
  const bars = Math.max(1, Math.ceil((duration - first) / bar - LEAST))
  const total = bars * beatsPerBar
  const room = cols - GRID_LABEL - 4
  const zooms = ZOOMS.filter((count, i) => i === 0 || (room >= count * beatsPerBar && (ZOOMS[i - 1] as number) < bars))
  const shownBars = Math.min(zoom, zooms.at(-1) as number)
  const perPage = Math.min(total, shownBars * beatsPerBar, Math.max(1, room))
  const cell = Math.max(1, Math.floor(room / (shownBars * beatsPerBar)))
  const span = useSpan(total, perPage, perPage >= beatsPerBar ? beatsPerBar : 1)
  const rows = Math.max(PICTURE_ROWS.min, Math.min(PICTURE_ROWS.max, screenRows - AROUND))

  const beatsOf = (cut: BenchStem): BeatRange => {
    const from = Math.round((((cut.from ?? 0) - first) / beat) * 1000) / 1000
    return { from, to: from + (cut.bars ?? 1) * beatsPerBar }
  }
  const picked = cuts.find(({ id }) => id === pickedId)
  const pick = (cut: BenchStem) => {
    setPicked(cut.id)
    const there = beatsOf(cut)
    // One that was made with other bars can begin before the first of these.
    transport.onRange({ from: Math.max(0, there.from), to: Math.max(0, there.from) + there.to - there.from })
    span.show(Math.max(0, there.from))
  }

  const loaded = useEffectEvent((next: Source) => {
    setSource(next)
    setNote('')
    if (picked) pick(picked)
  })
  useEffect(() => {
    let isGone = false
    onLoad(asset).then(
      (next) => !isGone && loaded(next),
      (error: unknown) => !isGone && setNote(`It can't be shown: ${error instanceof Error ? error.message : String(error)}`),
    )
    return () => void (isGone = true)
    // Only once: the file never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset])
  const hear = useEffectEvent((next: Cutting) => props.onCutting(next))
  useEffect(() => hear({ from: first, bars }), [first, bars])

  const snap = (next: BeatRange) => wholeBars(next, beatsPerBar, total)
  const mark = (next: BeatRange) => {
    transport.onRange(next)
    span.show(next.from)
  }
  const length = range ? Math.round((range.to - range.from) / beatsPerBar) : 0
  const start = range ? first + range.from * beat : 0
  const isMoved = picked !== undefined && range !== null && (Math.abs((picked.from ?? 0) - start) > 1e-3 || picked.bars !== length)
  const canCreate = range !== null && source !== null && !loading
  const create = () => setPicked(props.onCreate(start, length))
  const nudge = (by: number) => {
    if (!range) return
    const size = range.to - range.from
    const from = Math.max(0, Math.min(total - size, range.from + by))
    mark({ from, to: from + size })
  }
  const stretch = (by: number) => {
    const to = range ? range.to + by * beatsPerBar : 0
    if (range && to > range.from && to <= total) transport.onRange({ from: range.from, to })
  }
  const forget = () => {
    setPicked(null)
    if (range) transport.onSeek(range.from)
  }
  usePlayKeys(props.onPlay)
  useShortcut('c', create, { enabled: canCreate })
  useShortcut('ArrowLeft', () => nudge(-1), { enabled: range !== null })
  useShortcut('ArrowRight', () => nudge(1), { enabled: range !== null })
  useShortcut('Shift+ArrowLeft', () => stretch(-1), { enabled: range !== null })
  useShortcut('Shift+ArrowRight', () => stretch(1), { enabled: range !== null })
  useShortcut('Escape', forget, { enabled: range !== null })
  useShortcut('Delete', () => picked && props.onRemove(picked.id), { enabled: picked !== undefined })

  const findBeat = () => {
    if (!source) return
    setNote('Listening for the beat...')
    // So that this is on the screen first.
    setTimeout(() => {
      const found = findTempo(source.samples, source.sampleRate)
      if (!found) return setNote('No clear beat was found. Set the BPM and the first beat by ear, with the click on.')
      props.onBpm(found.bpm)
      setFirst(found.first)
      setNote(`Found ${found.bpm} BPM, now the tempo of the whole project. Is another beat the first of the bar? Move it with the arrows.`)
    }, 50)
  }

  const zoomItems = zooms.map((count): ListItem => ({ id: `${count}`, label: inBars(count) }))
  const numbers = Array.from({ length: Math.ceil((span.to - span.from) / beatsPerBar) }, (_, i) => `${Math.floor(span.from / beatsPerBar) + i + 1}`.slice(0, beatsPerBar * cell - 1).padEnd(beatsPerBar * cell)).join('')
  const place = range && `${inBars(length)} from bar ${Math.floor(range.from / beatsPerBar) + 1}, beat ${Math.floor(range.from % beatsPerBar) + 1}, at ${seconds(start)}.`

  return (
    <>
      <Panel title="Create loop from audio">
        <Row gap={compact ? 1 : 2}>
          <Button onClick={props.onPlay}>{playing ? ' ■ Stop (Space) ' : ' ► Play (Space) '}</Button>
          <Label width={compact ? 18 : 40}>{stemSource(stem)}</Label>
          <Checkbox value={isClicking} onChange={setClicking}>click</Checkbox>
          <Spacer />
          <Button onClick={props.onDone}> Done </Button>
        </Row>
        <Row gap={1}>
          <Button disabled={!source} onClick={findBeat}>{compact ? ' Find beat ' : ' Find the beat '}</Button>
          <NumberField label="BPM" value={bpm} min={BPM_MIN} max={BPM_MAX} onChange={props.onBpm} />
          <Label>{compact ? '1st beat' : 'First beat at'}</Label>
          <Button onClick={() => setFirst(intoBar(first - beat, bar))}>◄</Button>
          <Fader name="First beat" width={compact ? 10 : 24} valueWidth={8} min={0} max={Math.floor(bar * 1000) / 1000} step={0.001} value={first} format={seconds} start={0} onChange={(next) => setFirst(intoBar(next, bar))} />
          <Button onClick={() => setFirst(intoBar(first + beat, bar))}>►</Button>
        </Row>
      </Panel>
      <Timeline
        title="Audio" left={GRID_LABEL} span={span} cell={cell} beatsPerBar={beatsPerBar} stepsPerBeat={1} playing={playing} {...transport} snap={snap} isHeld={() => false}
      >
        <Row>
          <Label width={GRID_LABEL}>Bar</Label>
          <Label>{numbers}</Label>
        </Row>
        {source ? (
          <AudioView
            samples={source.samples} sampleRate={source.sampleRate} first={first} beat={beat} beatsPerBar={beatsPerBar} span={span} left={GRID_LABEL} cell={cell} rows={rows}
            blocks={cuts.map((cut) => ({ id: cut.id, name: cut.name.trim() || stemSource(cut), ...beatsOf(cut) }))} picked={picked?.id ?? null}
            caret={caret} range={range} playing={playing} snap={snap} onSeek={transport.onSeek} onRange={transport.onRange}
            onPick={(id) => {
              const cut = cuts.find((one) => one.id === id)
              if (cut) pick(cut)
            }}
          />
        ) : <Label height={rows}>{note}</Label>}
      </Timeline>
      <Below>
        <Row gap={1}>
          <Button disabled={!span.canBack} onClick={span.back}> ◄ </Button>
          <Label>{`of ${inBars(bars)}`}</Label>
          <Button disabled={!span.canForward} onClick={span.forward}> ► </Button>
          <Label>Show</Label>
          <Dropdown width={11} items={zoomItems} value={`${shownBars}`} onChange={(id) => setZoom(Number(id))} />
          <Button disabled={!canCreate} onClick={create}> Create loop (C) </Button>
          {props.onWhole && !compact && <Button onClick={props.onWhole}> Whole file... </Button>}
        </Row>
        <Row gap={1}>
          <Label>Loop</Label>
          {picked ? (
            <>
              <TextField width={compact ? 18 : 28} maxLength={60} placeholder={stemSource(picked)} value={picked.name} onChange={(name) => props.onRename(picked.id, name)} />
              <Button disabled={!isMoved} onClick={() => props.onMove(picked.id, start, length)}> Move it here </Button>
              <Button onClick={() => props.onRemove(picked.id)}> Remove </Button>
            </>
          ) : <Label>{cuts.length === 0 ? 'none yet' : compact ? 'click one to change it' : 'click one in the row "Loops" to hear or change it'}</Label>}
          {props.onWhole && compact && !picked && <Button onClick={props.onWhole}> Whole file... </Button>}
        </Row>
        <Label>{place ? `${place}${compact ? '' : ' Arrow keys move it by a beat, with Shift they change its length.'}` : 'Drag over the beats of a loop to hear it again and again. It gets whole bars.'}</Label>
        <Label>{source && note ? note : compact ? 'Loops play parts of this one file.' : 'Loops play parts of this one file, which is in the project only once. They are stems: put them together with New arrangement (A).'}</Label>
      </Below>
    </>
  )
}
