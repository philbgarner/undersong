import type { ListItem } from 'atomic-tui'
import { Dropdown, Label, Row, Slider, Text } from 'atomic-tui/react'
import { ECHO_REPEAT_MAX, FILTER_HERTZ, REVERB_SECONDS } from '../../src/index.ts'
import { Dialog } from './frames.ts'
import { stemLabel, type Bench, type BenchStem } from './bench.ts'
import { hertz } from './sound.ts'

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

// Hearing goes by ratios, so the sliders of the filters do too. At their end they take nothing away.
const { min: LOW, max: HIGH } = FILTER_HERTZ
const toSlider = (value: number) => Math.log(value / LOW) / Math.log(HIGH / LOW)
const fromSlider = (at: number) => Math.round(LOW * (HIGH / LOW) ** at)
const cutFormat = (off: number) => (at: number) => (at === off ? 'off' : hertz(fromSlider(at)))
const lowFormat = cutFormat(0)
const highFormat = cutFormat(1)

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
        <Label width={20}>Low cut (high-pass)</Label>
        <Slider width={30} min={0} max={1} step={0.01} value={toSlider(stem?.lowCut ?? LOW)} format={lowFormat} onChange={(at) => onStem({ lowCut: fromSlider(at) })} />
      </Row>
      <Row gap={1}>
        <Label width={20}>High cut (low-pass)</Label>
        <Slider width={30} min={0} max={1} step={0.01} value={toSlider(stem?.highCut ?? HIGH)} format={highFormat} onChange={(at) => onStem({ highCut: fromSlider(at) })} />
      </Row>
      <Row gap={1}>
        <Label width={20}>Echo</Label>
        <Slider width={30} min={0} max={1} step={0.05} value={stem?.echo ?? 0} format={percent} onChange={(next) => onStem({ echo: next })} />
      </Row>
      <Row gap={1}>
        <Label width={20}>Reverb</Label>
        <Slider width={30} min={0} max={1} step={0.05} value={stem?.reverb ?? 0} format={percent} onChange={(next) => onStem({ reverb: next })} />
      </Row>
      <Text>The same for every stem:</Text>
      <Row gap={1}>
        <Label width={20}>Echo every</Label>
        <Dropdown width={16} items={items} value={`${echo.beats}`} onChange={(id) => onBench({ echo: { ...echo, beats: Number(id) } })} />
      </Row>
      <Row gap={1}>
        <Label width={20}>It goes on</Label>
        <Slider
          width={30} min={0} max={ECHO_REPEAT_MAX} step={0.05} value={echo.repeat} format={percent}
          onChange={(repeat) => onBench({ echo: { ...echo, repeat } })}
        />
      </Row>
      <Row gap={1}>
        <Label width={20}>Reverb lasts</Label>
        <Slider
          width={30} min={REVERB_SECONDS.min} max={REVERB_SECONDS.max} step={0.1} value={reverb.seconds} format={seconds}
          onChange={(next) => onBench({ reverb: { seconds: next } })}
        />
      </Row>
    </Dialog>
  )
}
