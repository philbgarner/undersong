import type { ListItem } from 'atomic-tui'
import { Dropdown, Label, Row, Slider, Text } from 'atomic-tui/react'
import { ECHO_REPEAT_MAX, REVERB_SECONDS } from '../../src/index.ts'
import { Dialog } from './frames.ts'
import { stemLabel, type Bench, type BenchStem } from './bench.ts'

const BEATS: readonly { beats: number; label: string }[] = [
  { beats: 0.25, label: '1/4 beat' },
  { beats: 0.5, label: '1/2 beat' },
  { beats: 0.75, label: '3/4 beat' },
  { beats: 1, label: '1 beat' },
  { beats: 1.5, label: '1 1/2 beats' },
  { beats: 2, label: '2 beats' },
]
const CLOSE = [{ id: 'close', label: 'Close' }]
const percent = (value: number) => `${Math.round(value * 100)}%`
const seconds = (value: number) => `${value.toFixed(1)} s`

interface EffectsDialogProps {
  bench: Bench
  /** Whose effects these are. Undefined: closed. */
  stem: BenchStem | undefined
  onStem(change: Partial<BenchStem>): void
  onBench(change: Partial<Bench>): void
  onClose(): void
}

export function EffectsDialog({ bench, stem, onStem, onBench, onClose }: EffectsDialogProps) {
  const { echo, reverb } = bench
  // One from a project that was edited by hand is offered too.
  const known = BEATS.some(({ beats }) => beats === echo.beats) ? BEATS : [...BEATS, { beats: echo.beats, label: `${echo.beats} beats` }]
  const items: ListItem[] = known.map(({ beats, label }) => ({ id: `${beats}`, label }))
  return (
    <Dialog open={stem !== undefined} title="Effects" dim={false} width={56} maxWidth={56} buttons={CLOSE} onSelect={onClose} onClose={onClose}>
      <Text>{`Only for ${stem ? stemLabel(stem) : 'this stem'}:`}</Text>
      <Row gap={1}>
        <Label width={16}>Echo</Label>
        <Slider width={34} min={0} max={1} step={0.05} value={stem?.echo ?? 0} format={percent} onChange={(next) => onStem({ echo: next })} />
      </Row>
      <Row gap={1}>
        <Label width={16}>Reverb</Label>
        <Slider width={34} min={0} max={1} step={0.05} value={stem?.reverb ?? 0} format={percent} onChange={(next) => onStem({ reverb: next })} />
      </Row>
      <Text>The same for every stem:</Text>
      <Row gap={1}>
        <Label width={16}>Echo every</Label>
        <Dropdown width={16} items={items} value={`${echo.beats}`} onChange={(id) => onBench({ echo: { ...echo, beats: Number(id) } })} />
      </Row>
      <Row gap={1}>
        <Label width={16}>It goes on</Label>
        <Slider
          width={34} min={0} max={ECHO_REPEAT_MAX} step={0.05} value={echo.repeat} format={percent}
          onChange={(repeat) => onBench({ echo: { ...echo, repeat } })}
        />
      </Row>
      <Row gap={1}>
        <Label width={16}>Reverb lasts</Label>
        <Slider
          width={34} min={REVERB_SECONDS.min} max={REVERB_SECONDS.max} step={0.1} value={reverb.seconds} format={seconds}
          onChange={(next) => onBench({ reverb: { seconds: next } })}
        />
      </Row>
    </Dialog>
  )
}
