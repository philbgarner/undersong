// Echo, reverb and cuts, the same wherever they are set.
import type { ListItem } from 'atomic-tui'
import { Button, Column, Dropdown, Label, Row } from 'atomic-tui/react'
import {
  DEFAULT_ECHO, DEFAULT_REVERB, ECHO_REPEAT_MAX, FILTER_HERTZ, REVERB_SECONDS, REVERB_SIZE, REVERB_TONE, ROOMS, type Echo, type Filters, type Reverb,
} from '../../src/index.ts'
import { hertz, percent } from './sound.ts'
import { ValueSlider } from './ValueSlider.tsx'

/** As note values, where a beat is a quarter. */
const TIMES: readonly { beats: number; label: string }[] = [
  { beats: 0.25, label: '1/16' },
  { beats: 0.5, label: '1/8' },
  { beats: 0.75, label: '1/8 dotted' },
  { beats: 1, label: '1/4' },
  { beats: 1.5, label: '1/4 dotted' },
  { beats: 2, label: '1/2' },
]
const ROOM_ITEMS: ListItem[] = ROOMS.map(({ id, name }) => ({ id, label: name }))
const seconds = (value: number) => `${value.toFixed(1)} s`
const times = (value: number) => `${value.toFixed(2)}x`
const lowFormat = (value: number) => (value <= FILTER_HERTZ.min ? 'off' : hertz(value))
const highFormat = (value: number) => (value >= FILTER_HERTZ.max ? 'off' : hertz(value))
const LABEL = 12

export interface EffectControlsProps {
  echo: Echo
  reverb: Reverb
  cuts: { lowCut?: number | undefined; highCut?: number | undefined }
  /** Of each slider. */
  width: number
  /** Echo and reverb next to each other. */
  wide: boolean
  /** `setting` is the same for changes that belong together. */
  onEcho(echo: Echo, setting: string): void
  onReverb(reverb: Reverb, setting: string): void
  onCuts(cuts: Filters): void
  /** Gives all the other stems the same echo and room. */
  onShare(): void
}

export function EffectControls({ echo, reverb, cuts, width, wide, onEcho, onReverb, onCuts, onShare }: EffectControlsProps) {
  // One from a project that was edited by hand is offered too.
  const known = TIMES.some(({ beats }) => beats === echo.beats) ? TIMES : [...TIMES, { beats: echo.beats, label: `${echo.beats} beats` }]
  const room = ROOMS.find(({ room: one }) => one.seconds === reverb.seconds && one.size === reverb.size && one.tone === reverb.tone)
  const common = { labelWidth: LABEL, width }
  const left = (
    <Column>
      <ValueSlider {...common} label="Echo" min={0} max={1} step={0.01} value={echo.amount} format={percent} onChange={(amount) => onEcho({ ...echo, amount }, 'amount')} />
      <Row gap={1}>
        <Label width={LABEL}>Echo time</Label>
        <Dropdown width={14} items={known.map(({ beats, label }) => ({ id: `${beats}`, label }))} value={`${echo.beats}`} onChange={(id) => onEcho({ ...echo, beats: Number(id) }, 'beats')} />
      </Row>
      <ValueSlider
        {...common} label="Feedback" min={0} max={ECHO_REPEAT_MAX} step={0.01} value={echo.repeat} format={percent} start={DEFAULT_ECHO.repeat}
        onChange={(repeat) => onEcho({ ...echo, repeat }, 'repeat')}
      />
      <ValueSlider {...common} label="HP Filter" byRatio {...FILTER_HERTZ} step={0.005} value={cuts.lowCut ?? FILTER_HERTZ.min} format={lowFormat} start={FILTER_HERTZ.min} onChange={(lowCut) => onCuts({ lowCut })} />
      <ValueSlider {...common} label="LP Filter" byRatio {...FILTER_HERTZ} step={0.005} value={cuts.highCut ?? FILTER_HERTZ.max} format={highFormat} start={FILTER_HERTZ.max} onChange={(highCut) => onCuts({ highCut })} />
    </Column>
  )
  const right = (
    <Column>
      <ValueSlider {...common} label="Reverb" min={0} max={1} step={0.01} value={reverb.amount} format={percent} onChange={(amount) => onReverb({ ...reverb, amount }, 'amount')} />
      <Row gap={1}>
        <Label width={LABEL}>Room</Label>
        <Dropdown
          width={14} items={ROOM_ITEMS} value={room?.id ?? ''} placeholder="own"
          onChange={(id) => onReverb({ ...reverb, ...ROOMS.find((one) => one.id === id)?.room }, 'room')}
        />
        <Button onClick={onShare}>For all stems</Button>
      </Row>
      <ValueSlider {...common} label="Length" {...REVERB_SECONDS} step={0.1} value={reverb.seconds} format={seconds} start={DEFAULT_REVERB.seconds} onChange={(next) => onReverb({ ...reverb, seconds: next }, 'seconds')} />
      <ValueSlider {...common} label="Size" {...REVERB_SIZE} step={0.05} value={reverb.size} format={times} start={DEFAULT_REVERB.size} onChange={(size) => onReverb({ ...reverb, size }, 'size')} />
      <ValueSlider {...common} label="Brightness" {...REVERB_TONE} step={0.01} value={reverb.tone} format={percent} start={DEFAULT_REVERB.tone} onChange={(tone) => onReverb({ ...reverb, tone }, 'tone')} />
    </Column>
  )
  return wide ? <Row gap={2}>{left}{right}</Row> : <>{left}{right}</>
}
