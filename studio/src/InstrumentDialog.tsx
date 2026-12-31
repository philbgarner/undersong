import type { ListItem } from 'atomic-tui'
import { Column, Dropdown, Label, Row, Scroll, useGrid } from 'atomic-tui/react'
import { INSTRUMENT_RANGES, type Instrument, type Wave } from '../../src/synth/index.ts'
import { Dialog } from './frames.ts'
import { SETTINGS } from './sound.ts'
import { sliderCols, VALUE_COLS, ValueSlider } from './ValueSlider.tsx'

const WAVE_ITEMS: ListItem[] = [
  { id: 'sine', label: 'sine: soft' },
  { id: 'triangle', label: 'triangle: mellow' },
  { id: 'square', label: 'square: hollow' },
  { id: 'saw', label: 'saw: rich' },
]
const ALL_WAVES: ListItem[] = [...WAVE_ITEMS, { id: 'own', label: 'your own sound' }]
const CLOSE = [{ id: 'close', label: 'Close' }]
const LABEL = 20

interface InstrumentDialogProps {
  open: boolean
  name: string
  instrument: Instrument
  /** The instrument as its preset has it, to go back to. */
  preset: Instrument | undefined
  onChange(change: Partial<Instrument>, setting: string): void
  onClose(): void
}

/** Every setting of an instrument. */
export function InstrumentDialog({ open, name, instrument, preset, onChange, onClose }: InstrumentDialogProps) {
  const { cols, rows } = useGrid()
  const width = Math.min(72, cols - 2)
  return (
    <Dialog open={open} title={`Sound of ${name}`} dim={false} width={width} maxWidth={72} buttons={CLOSE} onSelect={onClose} onClose={onClose}>
      <Scroll height={Math.min(SETTINGS.length + 1, rows - 6)}>
        <Column width="fill">
          <Row gap={1}>
            <Label width={LABEL}>Wave</Label>
            <Dropdown width={22} items={instrument.tone ? ALL_WAVES : WAVE_ITEMS} value={instrument.wave} onChange={(id) => onChange({ wave: id as Wave }, 'wave')} />
          </Row>
          {SETTINGS.map(({ key, ...setting }) => (
            <ValueSlider
              key={key} {...setting} {...INSTRUMENT_RANGES[key]} labelWidth={LABEL} width={sliderCols(width - LABEL - VALUE_COLS - 6)}
              value={instrument[key]} start={preset?.[key]} onChange={(value) => onChange({ [key]: value }, key)}
            />
          ))}
        </Column>
      </Scroll>
    </Dialog>
  )
}
