// The stems as on a mixing desk. What is muted or soloed here is so only for listening.
import { Button, Row, Scroll, Text } from 'atomic-tui/react'
import { stemLabel, type Bench, type Listening } from './bench.ts'
import { MuteLamp, SoloLamp } from './Lamp.ts'
import { LevelMeter } from './Meter.tsx'
import { percent } from './sound.ts'
import { Fader } from './Turnable.tsx'
import { LOOP_VOLUME, stemPeaks } from './useBench.ts'

interface MixerProps {
  cols: number
  rows: number
  bench: Pick<Bench, 'stems'>
  listening: Listening
  selected: string | undefined
  onSelect(id: string): void
  onMute(id: string): void
  onSolo(id: string, isMore: boolean): void
  onVolume(id: string, volume: number): void
}

export function Mixer({ cols, rows, bench: { stems }, listening, selected, onSelect, onMute, onSolo, onVolume }: MixerProps) {
  const name = Math.min(20, Math.max(10, cols - 46))
  const fader = Math.min(24, Math.max(6, cols - name - 26))
  const meter = Math.max(5, cols - name - fader - 17)
  return (
    <Scroll height={rows}>
      {stems.length === 0 && <Text>There are no stems yet.</Text>}
      {stems.map((stem) => (
        <Row key={stem.id} gap={1}>
          <Button width={name} onClick={() => onSelect(stem.id)}>{`${stem.id === selected ? '►' : ' '} ${stemLabel(stem).slice(0, name - 4).padEnd(name - 4)}`}</Button>
          <Row>
            <MuteLamp isMuted={listening.muted.has(stem.id)} onClick={() => onMute(stem.id)} />
            <SoloLamp isSolo={listening.soloed.has(stem.id)} onClick={(isMore) => onSolo(stem.id, isMore)} />
          </Row>
          <Fader name={`Volume of ${stemLabel(stem)}`} width={fader} valueWidth={4} min={0} max={1} step={0.01} value={stem.volume} format={percent} start={stem.pattern ? LOOP_VOLUME : 1} onChange={(volume) => onVolume(stem.id, volume)} />
          <LevelMeter width={meter} name={`Level of ${stemLabel(stem)}`} read={stemPeaks(stem.id)} />
        </Row>
      ))}
    </Scroll>
  )
}
