// What each row of a drum kit begins with: its name, mute, solo and a small meter.
import { useMemo } from 'react'
import { Button, Column, Row, useTheme } from 'atomic-tui/react'
import type { Drum } from '../../src/synth/index.ts'
import type { GridRow } from './NoteGrid.ts'
import { MuteLamp, SoloLamp } from './Lamp.ts'
import { LevelMeter } from './Meter.tsx'

const NAME = 11
/** All the columns, with the gap before the steps. */
export const headCols = (compact: boolean) => NAME + 6 + (compact ? 4 : 6) + 1

interface DrumHeadsProps {
  rows: readonly GridRow[]
  drums: readonly Drum[]
  selected: number
  solo: ReadonlySet<number>
  compact: boolean
  onSelect(drum: number): void
  onMute(drum: number): void
  onSolo(drum: number, isMore: boolean): void
  /** How loud a drum is now. */
  levelOf(drum: number): number
}

export function DrumHeads({ rows, drums, selected, solo, compact, onSelect, onMute, onSolo, levelOf }: DrumHeadsProps) {
  const { colors } = useTheme()
  const lit = useMemo(() => ({ background: colors.accent, text: colors.accentText, hoverBg: colors.accent, pressedBg: colors.accent }), [colors])
  return (
    <Column width={headCols(compact)}>
      {rows.map(({ pitch, label }) => (
        <Row key={pitch}>
          <Button width={NAME} style={pitch === selected ? lit : undefined} onClick={() => onSelect(pitch)}>{label.slice(0, NAME - 2).padEnd(NAME - 2)}</Button>
          <MuteLamp isMuted={drums[pitch]?.muted === true} onClick={() => onMute(pitch)} />
          <SoloLamp isSolo={solo.has(pitch)} onClick={(isMore) => onSolo(pitch, isMore)} />
          <LevelMeter width={compact ? 4 : 6} name={`Level of ${label}`} sides={1} read={() => [levelOf(pitch)]} />
        </Row>
      ))}
    </Column>
  )
}
