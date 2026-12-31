// Cuts a tone out of a sound: a piece so short that, repeated, it is one wave. Any note can be played with it.
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react'
import type { CellPainter, ListItem } from 'atomic-tui'
import { Button, Checkbox, Draw, Dropdown, Label, Row, Slider, Text, useGrid, useTheme } from 'atomic-tui/react'
import { cutTone, loudestAt, TONE_SECONDS, toneWave, type Tone } from '../../src/synth/index.ts'
import { Dialog } from './frames.ts'
import { pickFiles } from './browserFiles.ts'

/** One channel of a sound, to cut from. */
export interface Source {
  name: string
  samples: Float32Array
  sampleRate: number
}

const BUTTONS = [{ id: 'use', label: 'Use it' }, { id: 'cancel', label: 'Cancel' }]
const WAIT = [{ id: 'cancel', label: 'Cancel' }]
const milliseconds = (value: number) => `${(value * 1000).toFixed(1)} ms`
const seconds = (value: number) => `${value.toFixed(3)} s`
const byRatio = Math.log(TONE_SECONDS.max / TONE_SECONDS.min)
const START_LENGTH = 0.02

/** The highest and lowest value in each of `count` parts. */
function outline(samples: Float32Array, count: number): [low: number, high: number][] {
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
      <Slider width="fill" showValue={false} min={0} max={1} step={0.001} value={mark ?? 0} onChange={onPick} />
    </>
  )
}

interface ToneDialogProps {
  /** Sounds that are there already, by id. */
  sounds: readonly { id: string; name: string }[]
  onLoad(from: string | File): Promise<Source>
  /** Plays a note with it. */
  onTry(tone: Tone): void
  onUse(tone: Tone): void
  onClose(): void
}

/** Mounted only while it is open. */
export function ToneDialog({ sounds, onLoad, onTry, onUse, onClose }: ToneDialogProps) {
  const { cols } = useGrid()
  const [source, setSource] = useState<Source | null>(null)
  const [from, setFrom] = useState('')
  const [note, setNote] = useState('')
  const [start, setStart] = useState(0)
  const [length, setLength] = useState(START_LENGTH)
  const [fit, setFit] = useState(true)
  const items = useMemo<ListItem[]>(() => sounds.map(({ id, name }) => ({ id, label: name })), [sounds])

  const load = async (what: string | File) => {
    setNote('Loading...')
    try {
      const loaded = await onLoad(what)
      setSource(loaded)
      setStart(loudestAt(loaded.samples, loaded.sampleRate))
      setFrom(typeof what === 'string' ? what : '')
      setNote('')
    } catch (error) {
      setNote(`It can't be used: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const tone = useMemo(
    () => source && cutTone(source.samples, source.sampleRate, { start, seconds: length, fit }, source.name),
    [source, start, length, fit],
  )
  const wave = useMemo(() => tone && toneWave(tone), [tone])
  const hear = useEffectEvent((one: Tone) => onTry(one))
  // Every new tone is heard, once the slider rests for a moment.
  useEffect(() => {
    if (!tone) return
    const timer = setTimeout(() => hear(tone), 120)
    return () => clearTimeout(timer)
  }, [tone])

  const duration = source ? source.samples.length / source.sampleRate : 0
  const width = Math.min(70, cols - 2)
  return (
    <Dialog
      open title="A tone from your own sound" dim={false} width={width} maxWidth={70} gap={0} buttons={tone ? BUTTONS : WAIT} onClose={onClose}
      onSelect={(id) => (id === 'use' && tone ? onUse(tone) : onClose())}
    >
      <Text>A very short piece of a sound, repeated, is a tone that can play every note.</Text>
      <Row gap={1}>
        <Button onClick={() => pickFiles('audio/*', false, ([file]) => file && void load(file))}>Open a file...</Button>
        {items.length > 0 && <Label>or</Label>}
        {items.length > 0 && <Dropdown width={26} items={items} value={from} placeholder="one of your stems" onChange={(id) => void load(id)} />}
      </Row>
      {note !== '' && <Text>{note}</Text>}
      {source && wave && tone && (
        <>
          <Label>{`${source.name}: cut at ${seconds(start)}`}</Label>
          <Picture samples={source.samples} mark={duration > 0 ? start / duration : 0} height={3} onPick={(at) => setStart(at * duration)} />
          <Label>{tone.cycles > 1 ? `The piece, ${tone.cycles} waves long` : 'The piece'}</Label>
          <Picture samples={wave} height={4} />
          <Row gap={1}>
            <Label width={9}>Exactly</Label>
            <Slider
              width={width - 14} min={Math.max(0, start - 0.05)} max={Math.min(duration, start + 0.05)} step={0.0005} value={start} format={seconds}
              onChange={setStart}
            />
          </Row>
          <Row gap={1}>
            <Label width={9}>Length</Label>
            <Slider
              width={width - 14} min={0} max={1} step={0.01} value={Math.log(length / TONE_SECONDS.min) / byRatio}
              format={(at) => milliseconds(TONE_SECONDS.min * Math.exp(at * byRatio))}
              onChange={(at) => setLength(TONE_SECONDS.min * Math.exp(at * byRatio))}
            />
          </Row>
          <Row gap={2}>
            <Checkbox value={fit} onChange={setFit}>fit its pitch, if it has one</Checkbox>
            <Button onClick={() => onTry(tone)}>Hear it</Button>
          </Row>
        </>
      )}
    </Dialog>
  )
}
