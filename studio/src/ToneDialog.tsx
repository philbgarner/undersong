// Cuts a tone out of a sound: a piece so short that, repeated, it is one wave. Any note can be played with it.
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react'
import type { CellPainter, ListItem } from 'atomic-tui'
import { Button, Checkbox, Draw, Dropdown, Label, Row, Text, useGrid, useTheme } from 'atomic-tui/react'
import { cutTone, loudestAt, TONE_SECONDS, toneWave, type Cut, type Tone } from '../../src/synth/index.ts'
import { Dialog } from './frames.ts'
import { pickFiles } from './browserFiles.ts'
import { percent } from './sound.ts'
import { Fader } from './Turnable.tsx'

/** One channel of a sound, to cut from. */
export interface Source {
  /** Under which it is kept. */
  id: string
  name: string
  samples: Float32Array
  sampleRate: number
}

/** What to cut from: a new file, a stem, or a sound that was kept, by their ids. */
export type SourceChoice = { file: File } | { stem: string } | { source: string }

const BUTTONS = [{ id: 'use', label: 'Use it' }, { id: 'cancel', label: 'Cancel' }]
const WAIT = [{ id: 'cancel', label: 'Cancel' }]
const milliseconds = (value: number) => `${(value * 1000).toFixed(1)} ms`
const seconds = (value: number) => `${value.toFixed(3)} s`
const START_LENGTH = 0.02
const LOADING = 'Loading...'

/** The highest and lowest value in each of `count` parts. */
export function outline(samples: Float32Array, count: number): [low: number, high: number][] {
  const size = samples.length / count
  return Array.from({ length: count }, (_, n) => {
    let [low, high] = [0, 0]
    const end = Math.max(Math.floor(n * size) + 1, Math.floor((n + 1) * size))
    for (let i = Math.floor(n * size); i < end; i++) {
      low = Math.min(low, samples[i] ?? 0)
      high = Math.max(high, samples[i] ?? 0)
    }
    return [low, high]
  })
}

function Picture({ samples, mark, height, onPick }: { samples: Float32Array; mark?: number; height: number; onPick?(at: number): void }) {
  const { colors } = useTheme()
  const [cols, setCols] = useState(0)
  const parts = useMemo(() => (cols > 0 ? outline(samples, cols) : []), [samples, cols])
  const loudest = Math.max(1e-5, ...parts.map(([low, high]) => Math.max(-low, high)))
  const draw = useCallback(
    (painter: CellPainter) => {
      if (painter.cols !== cols) queueMicrotask(() => setCols(painter.cols))
      const marked = mark === undefined ? -1 : Math.min(cols - 1, Math.floor(mark * cols))
      const middle = painter.rows
      parts.forEach(([low, high], x) => {
        // In half rows, from the top.
        const top = Math.min(middle - 1, Math.round(middle - (high / loudest) * middle))
        const bottom = Math.max(middle + 1, Math.round(middle - (low / loudest) * middle))
        for (let y = 0; y < painter.rows; y++) {
          const upper = y * 2 >= top && y * 2 < bottom
          const lower = y * 2 + 1 >= top && y * 2 + 1 < bottom
          const glyph = upper && lower ? '█' : upper ? '▀' : lower ? '▄' : x === marked ? '│' : ' '
          painter.put(x, y, glyph, { fg: x === marked ? colors.accent : colors.good })
        }
      })
    },
    [parts, loudest, cols, mark, colors],
  )
  const picture = <Draw width="fill" height={height} draw={draw} />
  if (!onPick) return picture
  return (
    <>
      {picture}
      <Fader name="Where it is cut" width={cols} valueWidth={0} min={0} max={1} step={0.001} value={mark ?? 0} format={percent} onChange={onPick} />
    </>
  )
}

interface ToneDialogProps {
  /** Sounds that are there already, by id. */
  sounds: readonly { id: string; name: string }[]
  onLoad(from: SourceChoice): Promise<Source>
  /** The tone it has now, to go on from how that was cut. */
  tone: Tone | undefined
  /** Every change, to be heard at once. */
  onChange(tone: Tone): void
  /** Plays a note with it. */
  onHear(tone: Tone): void
  onUse(): void
  /** What was changed is to be taken back. */
  onCancel(): void
}

/** What is cut, and where. */
interface Cutting extends Cut {
  source: Source
}

/** Mounted only while it is open. */
export function ToneDialog({ sounds, onLoad, tone: before, onChange, onHear, onUse, onCancel }: ToneDialogProps) {
  const { cols } = useGrid()
  const [cutting, setCutting] = useState<Cutting | null>(null)
  /** Whether something was changed. Opening it alone changes nothing. */
  const [touched, setTouched] = useState(false)
  const [from, setFrom] = useState('')
  const [note, setNote] = useState(before?.cut ? LOADING : '')
  const items = useMemo<ListItem[]>(() => sounds.map(({ id, name }) => ({ id, label: name })), [sounds])

  const load = (what: SourceChoice, cut?: Cut) =>
    onLoad(what).then(
      (source) => {
        setCutting((old) => ({ source, start: loudestAt(source.samples, source.sampleRate), seconds: old?.seconds ?? START_LENGTH, fit: old?.fit ?? true, ...cut }))
        setTouched(cut === undefined)
        setFrom('stem' in what ? what.stem : '')
        setNote('')
      },
      (error: unknown) => setNote(`It can't be used: ${error instanceof Error ? error.message : String(error)}`),
    )
  const reopen = useEffectEvent(() => {
    if (!before?.cut) return
    const { source, ...cut } = before.cut
    void load({ source }, cut)
  })
  useEffect(() => reopen(), [])
  const open = (what: SourceChoice) => {
    setNote(LOADING)
    void load(what)
  }

  const change = (part: Partial<Cut>) => {
    setCutting((old) => old && { ...old, ...part })
    setTouched(true)
  }
  const tone = useMemo((): Tone | null => {
    if (!cutting) return null
    const { source, ...cut } = cutting
    return { ...cutTone(source.samples, source.sampleRate, cut, source.name), cut: { ...cut, source: source.id } }
  }, [cutting])
  const wave = useMemo(() => tone && toneWave(tone), [tone])
  const pass = useEffectEvent((one: Tone) => onChange(one))
  // Every new tone is heard, once the slider rests for a moment.
  useEffect(() => {
    if (!tone || !touched) return
    const timer = setTimeout(() => pass(tone), 120)
    return () => clearTimeout(timer)
  }, [tone, touched])

  const source = cutting?.source
  const start = cutting?.start ?? 0
  const duration = source ? source.samples.length / source.sampleRate : 0
  const width = Math.min(70, cols - 2)
  const faderCols = Math.min(40, width - 24)
  return (
    <Dialog
      open title="A tone from your own sound" dim={false} width={width} maxWidth={70} gap={0} buttons={tone ? BUTTONS : WAIT} onClose={onCancel}
      onSelect={(id) => {
        if (id !== 'use' || !tone) return onCancel()
        // The last change may still be waiting to be heard.
        if (touched) onChange(tone)
        onUse()
      }}
    >
      <Text>A very short piece of a sound, repeated, is a tone that can play every note.</Text>
      <Row gap={1}>
        <Button onClick={() => pickFiles('audio/*', false, ([file]) => file && open({ file }))}>Open a file...</Button>
        {items.length > 0 && <Label>or</Label>}
        {items.length > 0 && <Dropdown width={26} items={items} value={from} placeholder="one of your stems" onChange={(id) => open({ stem: id })} />}
      </Row>
      {note !== '' && <Text>{note}</Text>}
      {cutting && source && wave && tone && (
        <>
          <Label>{`${source.name}: cut at ${seconds(start)}`}</Label>
          <Picture samples={source.samples} mark={duration > 0 ? start / duration : 0} height={3} onPick={(at) => change({ start: at * duration })} />
          <Label>{tone.cycles > 1 ? `The piece, ${tone.cycles} waves long` : 'The piece'}</Label>
          <Picture samples={wave} height={4} />
          <Row gap={1}>
            <Label width={9}>Exactly</Label>
            <Fader
              name="Where it is cut, exactly" width={faderCols} valueWidth={8} min={Math.max(0, start - 0.05)} max={Math.min(duration, start + 0.05)}
              typed={{ min: 0, max: duration }} step={0.0005} value={start} format={seconds} onChange={(next) => change({ start: next })}
            />
          </Row>
          <Row gap={1}>
            <Label width={9}>Length</Label>
            <Fader
              name="Length" width={faderCols} valueWidth={8} {...TONE_SECONDS} step={0.005} byRatio value={cutting.seconds} format={milliseconds}
              start={START_LENGTH} onChange={(next) => change({ seconds: next })}
            />
          </Row>
          <Row gap={2}>
            <Checkbox value={cutting.fit} onChange={(fit) => change({ fit })}>fit its pitch, if it has one</Checkbox>
            <Button onClick={() => onHear(tone)}>Hear it</Button>
          </Row>
        </>
      )}
    </Dialog>
  )
}
