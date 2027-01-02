// The front of the synth: every setting of an instrument, after the musician's own drawing.
import { useState } from 'react'
import type { ListItem } from 'atomic-tui'
import { Column, Dropdown, Label, RadioGroup, Row, Scroll } from 'atomic-tui/react'
import { INSTRUMENT_RANGES, type Instrument, type Wave } from '../../src/synth/index.ts'
import { envelopeLevel } from './envelope.ts'
import { LABEL_STYLE, METAL, plateRows, RADIO_STYLE, Plates, useAccent, type PlateItem } from './hardware.tsx'
import { Overlay } from './Overlay.tsx'
import { ENVELOPE_KEYS, envelopeOf, ENVELOPES, SETTINGS, withEnvelope, type Envelope, type EnvelopeOf, type NumberKey } from './sound.ts'
import { across, Knob, UprightFader } from './Turnable.tsx'

const WAVE_ITEMS: ListItem[] = [
  { id: 'sine', label: 'Sine - soft' },
  { id: 'triangle', label: 'Triangle - mellow' },
  { id: 'square', label: 'Square - hollow' },
  { id: 'saw', label: 'Saw - rich' },
]
const ALL_WAVES: ListItem[] = [...WAVE_ITEMS, { id: 'own', label: 'Your own sound' }]
const SHAPE_ITEMS: ListItem[] = ENVELOPES.map(({ id, label }) => ({ id, label }))

const PARTS: ListItem[] = [
  { id: 'waves', label: 'Tone' },
  { id: 'noise', label: 'Noise' },
]

const CURVE_ROWS = 3
const ROW_NAME = 6
/** The columns inside of each plate. */
const INSIDE = [across(3), across(4), across(2), ROW_NAME + across(4)]

/** The rows of a plate: one for a list, then two of knobs, each with its label and its value. */
const plateHeight = (knobRows: number) => 1 + 2 * (knobRows + 2)
/** All the rows that the synth needs, frames and all. */
export const synthRows = (room: number, knobRows: number) => plateRows(INSIDE.map((inside) => ({ inside })), room).length * (plateHeight(knobRows) + 2)

function EnvelopeCurve({ envelope, cols }: { envelope: Envelope; cols: number }) {
  const accent = useAccent()
  const [width, height] = [cols * 9, CURVE_ROWS * 16]
  const { points, level } = envelopeLevel(envelope)
  const spots = [...Array.from({ length: 101 }, (_, i) => i / 100), ...Object.values(points)].sort((a, b) => a - b)
  const line = spots.map((at) => `${(4 + at * (width - 8)).toFixed(1)} ${(height - 6 - level(at) * (height - 12)).toFixed(1)}`).join('L')
  return (
    <Overlay width={cols} height={CURVE_ROWS}>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="100%" role="img" aria-label="The volume of a note over time" style={{ display: 'block' }}>
        <rect x={0.5} y={2} width={width - 1} height={height - 4} rx={3} fill={METAL.slot} stroke={METAL.edge} strokeWidth={0.8} />
        <path d={`M${line}L${width - 4} ${height - 6}L4 ${height - 6}Z`} fill={accent} opacity={0.18} />
        <path d={`M${line}`} fill="none" stroke={accent} strokeWidth={1.6} strokeLinejoin="round" />
      </svg>
    </Overlay>
  )
}

interface SynthPanelProps {
  instrument: Instrument
  /** The instrument as its preset has it, to go back to. */
  preset: Instrument | undefined
  /** The columns there are. */
  room: number
  /** The rows there are: it scrolls if it needs more. */
  rows: number
  knobRows: number
  /** Changes with the same `setting` belong together. */
  onChange(change: Partial<Instrument>, setting: string): void
}

export function SynthPanel({ instrument, preset, room, rows, knobRows, onChange }: SynthPanelProps) {
  /** Whose envelope is shown. */
  const [part, setPart] = useState<EnvelopeOf>('waves')
  const needed = synthRows(room, knobRows)
  const propsOf = (key: NumberKey) => {
    const { short, name, step, byRatio, format } = SETTINGS[key]
    return {
      ...INSTRUMENT_RANGES[key], step, byRatio, format, name, label: short, value: instrument[key], start: preset?.[key],
      onChange: (value: number) => onChange({ [key]: value }, key),
    }
  }
  const knobs = (...keys: NumberKey[]) => <Row gap={1}>{keys.map((key) => <Knob key={key} rows={knobRows} {...propsOf(key)} />)}</Row>
  const space = (height: number) => <Row height={height} />
  const named = (name: string, ...keys: NumberKey[]) => (
    <Row>
      <Column>
        {space(Math.floor(knobRows / 2))}
        <Label width={ROW_NAME} style={LABEL_STYLE}>{name}</Label>
      </Column>
      {knobs(...keys)}
    </Row>
  )
  const contents = [
    <Column>
      <Row gap={1}>
        <Label style={LABEL_STYLE}>Wave</Label>
        <Dropdown width={across(3) - 5} items={instrument.tone ? ALL_WAVES : WAVE_ITEMS} value={instrument.wave} onChange={(id) => onChange({ wave: id as Wave }, 'wave')} />
      </Row>
      {knobs('second', 'interval', 'detune')}
      {knobs('waves', 'noise', 'volume')}
    </Column>,
    <Column>
      <Row gap={1}>
        <RadioGroup direction="row" style={RADIO_STYLE} items={PARTS} value={part} onChange={(id) => setPart(id as EnvelopeOf)} />
        <Dropdown width={13} items={SHAPE_ITEMS} value="" placeholder="ready-made" onChange={(id) => {
          const shape = ENVELOPES.find((one) => one.id === id)
          if (shape) onChange(withEnvelope(shape.envelope, part), `shape-${part}`)
        }} />
      </Row>
      <EnvelopeCurve envelope={envelopeOf(instrument, part)} cols={across(4)} />
      <Row gap={1}>
        {Object.values(ENVELOPE_KEYS[part]).map((key) => <UprightFader key={key} rows={2 * knobRows + 2 - CURVE_ROWS} {...propsOf(key)} />)}
      </Row>
    </Column>,
    <Row gap={1}>
      <Column>
        {space(1)}
        {knobs('cutoff')}
        {knobs('lowCut')}
      </Column>
      <Column>
        {space(1 + Math.floor((knobRows + 2) / 2))}
        {knobs('resonance')}
      </Column>
    </Row>,
    <Column>
      {space(1)}
      {/* Metal is the waves modulated by another one. */}
      {named('Filter', 'sweep', 'sweepTime', 'metal')}
      {named('Pitch', 'drop', 'dropTime', 'wobble', 'wobbleRate')}
    </Column>,
  ]
  const items: PlateItem[] = ['Voice', 'Amp Env', 'Filter', 'Modulations'].map((title, i) => ({ title, inside: INSIDE[i] as number, content: contents[i] }))
  // The bar of the scroll box takes a column.
  const plates = (cols: number) => <Plates items={items} room={cols} height={plateHeight(knobRows)} />
  return needed > rows ? <Scroll height={rows}>{plates(room - 1)}</Scroll> : <Column>{plates(room)}</Column>
}
