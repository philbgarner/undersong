import type { ListItem } from 'atomic-tui'
import { Column, Dropdown, Label, Row, Scroll, Slider, useGrid } from 'atomic-tui/react'
import type { Instrument, Wave } from '../../src/synth/index.ts'
import { Dialog } from './frames.ts'
import { fromSlider, SETTINGS, toSlider } from './sound.ts'

const WAVE_ITEMS: ListItem[] = [
  { id: 'sine', label: 'sine: soft' },
  { id: 'triangle', label: 'triangle: mellow' },
  { id: 'square', label: 'square: hollow' },
  { id: 'saw', label: 'saw: rich' },
]
const ALL_WAVES: ListItem[] = [...WAVE_ITEMS, { id: 'own', label: 'your own sound' }]
const CLOSE = [{ id: 'close', label: 'Close' }]

interface InstrumentDialogProps {
  open: boolean
  name: string
  instrument: Instrument
  onChange(change: Partial<Instrument>, setting: string): void
  onClose(): void
}

/** Every setting of an instrument. */
export function InstrumentDialog({ open, name, instrument, onChange, onClose }: InstrumentDialogProps) {
  const { cols, rows } = useGrid()
  return (
    <Dialog open={open} title={`Sound of ${name}`} dim={false} width={Math.min(64, cols - 2)} maxWidth={64} buttons={CLOSE} onSelect={onClose} onClose={onClose}>
      <Scroll height={Math.min(SETTINGS.length + 1, rows - 6)}>
        <Column width="fill">
          <Row gap={1}>
            <Label width={18}>Wave</Label>
            <Dropdown width={22} items={instrument.tone ? ALL_WAVES : WAVE_ITEMS} value={instrument.wave} onChange={(id) => onChange({ wave: id as Wave }, 'wave')} />
          </Row>
          {SETTINGS.map((setting) => (
            <Row key={setting.key} gap={1}>
              <Label width={18}>{setting.label}</Label>
              <Slider
                width={38} min={0} max={1} step={0.01} value={toSlider(setting, instrument[setting.key])}
                format={(at) => setting.format(fromSlider(setting, at))}
                onChange={(at) => onChange({ [setting.key]: fromSlider(setting, at) }, setting.key)}
              />
            </Row>
          ))}
        </Column>
      </Scroll>
    </Dialog>
  )
}
