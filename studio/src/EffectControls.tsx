// Echo, reverb and cuts, the same wherever they are set.
import type { ListItem } from 'atomic-tui'
import { Button, Column, Dropdown, Label, Row, Scroll } from 'atomic-tui/react'
import {
  DEFAULT_ECHO, DEFAULT_REVERB, ECHO_REPEAT_MAX, FILTER_HERTZ, REVERB_SECONDS, REVERB_SIZE, REVERB_TONE, ROOMS, type Echo, type Filters, type Reverb,
} from '../../src/index.ts'
import { PRESETS, withOwnSends, type Pattern } from '../../src/synth/index.ts'
import { LABEL_STYLE, plateRows, Plates, type PlateItem } from './hardware.tsx'
import { hertz, percent } from './sound.ts'
import { across, Knob, KNOB_ROWS } from './Turnable.tsx'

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

/** One for a list, then a knob with its label and its value, and the frame. */
const plateHeight = (knobRows: number) => 1 + knobRows + 2 + 2

export interface KitSends {
  pattern: Pattern
  /** The one whose amounts are shown. */
  drum: number
  onDrum(drum: number): void
  onSend(kind: 'echo' | 'reverb', amount: number): void
}

/** How much of one drum goes into the echo and the reverb. */
function drumPlate({ pattern, drum, onDrum, onSend }: KitSends, knobRows: number): PlateItem {
  // A kit from before can have an amount for all drums as well.
  const drums = withOwnSends(pattern).drums ?? []
  const preset = PRESETS.find(({ id }) => id === pattern.preset)?.sound.drums?.[drum]
  return {
    title: 'Drum', inside: across(2),
    content: (
      <Column>
        <Dropdown width={13} items={drums.map(({ name }, i) => ({ id: `${i}`, label: name }))} value={`${drum}`} onChange={(id) => onDrum(Number(id))} />
        <Row gap={1}>
          {([['echo', 'Echo'], ['reverb', 'Reverb']] as const).map(([kind, label]) => (
            <Knob
              key={kind} rows={knobRows} name={`${label} of ${drums[drum]?.name}`} label={label} min={0} max={1} step={0.01} value={drums[drum]?.[kind] ?? 0} format={percent}
              start={preset?.[kind] ?? 0} onChange={(amount) => onSend(kind, amount)}
            />
          ))}
        </Row>
      </Column>
    ),
  }
}

export interface EffectControlsProps {
  echo: Echo
  reverb: Reverb
  cuts: { lowCut?: number | undefined; highCut?: number | undefined }
  /** The columns there are. */
  room: number
  /** The rows there are: it scrolls if it needs more. */
  rows: number
  /** Of a drum kit, where each drum has amounts of its own in place of those of the loop. */
  kit?: KitSends | undefined
  /** `setting` is the same for changes that belong together. */
  onEcho(echo: Echo, setting: string): void
  onReverb(reverb: Reverb, setting: string): void
  onCuts(cuts: Filters): void
  /** Gives all the other stems the same echo and room. */
  onShare(): void
}

export function EffectControls({ echo, reverb, cuts, room, rows, kit, onEcho, onReverb, onCuts, onShare }: EffectControlsProps) {
  // One from a project that was edited by hand is offered too.
  const known = TIMES.some(({ beats }) => beats === echo.beats) ? TIMES : [...TIMES, { beats: echo.beats, label: `${echo.beats} beats` }]
  const kind = ROOMS.find(({ room: one }) => one.seconds === reverb.seconds && one.size === reverb.size && one.tone === reverb.tone)
  const makeItems = (knobRows: number): PlateItem[] => [
    ...(kit ? [drumPlate(kit, knobRows)] : []),
    {
      title: 'Echo', inside: across(2) + 3,
      content: (
        <Column>
          <Row gap={1}>
            <Label style={LABEL_STYLE}>Time</Label>
            <Dropdown width={15} items={known.map(({ beats, label }) => ({ id: `${beats}`, label }))} value={`${echo.beats}`} onChange={(id) => onEcho({ ...echo, beats: Number(id) }, 'beats')} />
          </Row>
          <Row gap={1}>
            {!kit && <Knob rows={knobRows} name="Echo" label="Amount" min={0} max={1} step={0.01} value={echo.amount} format={percent} start={DEFAULT_ECHO.amount} onChange={(amount) => onEcho({ ...echo, amount }, 'amount')} />}
            <Knob
              rows={knobRows} name="Echo Feedback" label="Feedback" min={0} max={ECHO_REPEAT_MAX} step={0.01} value={echo.repeat} format={percent} start={DEFAULT_ECHO.repeat}
              onChange={(repeat) => onEcho({ ...echo, repeat }, 'repeat')}
            />
          </Row>
        </Column>
      ),
    },
    {
      title: 'Reverb', inside: across(4),
      content: (
        <Column>
          <Row gap={1}>
            <Label style={LABEL_STYLE}>Room</Label>
            <Dropdown
              width={14} items={ROOM_ITEMS} value={kind?.id ?? ''} placeholder="own"
              onChange={(id) => onReverb({ ...reverb, ...ROOMS.find((one) => one.id === id)?.room }, 'room')}
            />
            <Button onClick={onShare}>For all stems</Button>
          </Row>
          <Row gap={1}>
            {!kit && <Knob rows={knobRows} name="Reverb" label="Amount" min={0} max={1} step={0.01} value={reverb.amount} format={percent} start={DEFAULT_REVERB.amount} onChange={(amount) => onReverb({ ...reverb, amount }, 'amount')} />}
            <Knob rows={knobRows} name="Reverb Length" label="Length" {...REVERB_SECONDS} step={0.1} value={reverb.seconds} format={seconds} start={DEFAULT_REVERB.seconds} onChange={(next) => onReverb({ ...reverb, seconds: next }, 'seconds')} />
            <Knob rows={knobRows} name="Reverb Size" label="Size" {...REVERB_SIZE} step={0.05} value={reverb.size} format={times} start={DEFAULT_REVERB.size} onChange={(size) => onReverb({ ...reverb, size }, 'size')} />
            <Knob rows={knobRows} name="Reverb Brightness" label="Bright" {...REVERB_TONE} step={0.01} value={reverb.tone} format={percent} start={DEFAULT_REVERB.tone} onChange={(tone) => onReverb({ ...reverb, tone }, 'tone')} />
          </Row>
        </Column>
      ),
    },
    {
      title: 'Filter', inside: across(2),
      content: (
        <Column>
          <Row height={1} />
          <Row gap={1}>
            <Knob rows={knobRows} name="LP Filter" label="LP" byRatio {...FILTER_HERTZ} step={0.005} value={cuts.highCut ?? FILTER_HERTZ.max} format={highFormat} start={FILTER_HERTZ.max} onChange={(highCut) => onCuts({ highCut })} />
            <Knob rows={knobRows} name="HP Filter" label="HP" byRatio {...FILTER_HERTZ} step={0.005} value={cuts.lowCut ?? FILTER_HERTZ.min} format={lowFormat} start={FILTER_HERTZ.min} onChange={(lowCut) => onCuts({ lowCut })} />
          </Row>
        </Column>
      ),
    },
  ]
  const needed = (knobRows: number) => plateRows(makeItems(knobRows), room).length * plateHeight(knobRows)
  const knobRows = needed(KNOB_ROWS.big) <= rows ? KNOB_ROWS.big : KNOB_ROWS.small
  // The bar of the scroll box takes a column.
  const plates = (cols: number) => <Plates items={makeItems(knobRows)} room={cols} height={plateHeight(knobRows) - 2} />
  return needed(knobRows) > rows ? <Scroll height={rows}>{plates(room - 1)}</Scroll> : <Column>{plates(room)}</Column>
}
