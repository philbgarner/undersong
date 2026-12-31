// A slider with its value beside it, which can be typed too: with the mouse a slider only goes from one cell to the next.
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { UiNode } from 'atomic-tui'
import { Button, Label, Row, Slider, TextField, useInput } from 'atomic-tui/react'
import { readValue } from './sound.ts'

const FIELD = 9
const RESET = 7
/** What is beside the slider and its label. */
export const VALUE_COLS = FIELD + RESET + 3

/** The most columns for a slider in this room. An odd number, as that has a cell for the middle. */
export const sliderCols = (room: number, most = 27) => {
  const cols = Math.max(9, Math.min(most, room))
  return cols % 2 ? cols : cols - 1
}

export interface ValueSliderProps {
  label: string
  labelWidth: number
  /** Of the slider alone. */
  width: number
  value: number
  min: number
  max: number
  /** What can be typed, where that is more than the slider has. */
  typed?: { min: number; max: number }
  /** Of the arrow keys. With `byRatio` it is a part of the whole way, from 0 to 1. */
  step: number
  /** Hearing goes by ratios, so times and frequencies do too. */
  byRatio?: boolean
  format(value: number): string
  /** What it goes back to. Left out: there is no button for that. */
  start?: number | undefined
  onChange(value: number): void
}

export function ValueSlider({ label, labelWidth, width, value, min, max, typed: most = { min, max }, step, byRatio = false, format, start, onChange }: ValueSliderProps) {
  const input = useInput()
  const field = useRef<UiNode>(null)
  const text = format(value)
  /** What is in the field while somebody types. */
  const [typed, setTyped] = useState<string | null>(null)
  const at = byRatio ? Math.log(value / min) / Math.log(max / min) : value
  const back = (next: number) => Math.min(max, Math.max(min, byRatio ? min * (max / min) ** next : next))
  const take = () => {
    if (typed === null) return
    setTyped(null)
    const number = typed === text ? null : readValue(typed, text)
    if (number !== null) onChange(Math.min(most.max, Math.max(most.min, number)))
  }
  // Leaving the field counts as Enter.
  const leave = useEffectEvent(take)
  useEffect(() => {
    let had = false
    return input.subscribe(() => {
      const has = input.focused !== null && input.focused === field.current
      if (had && !has) leave()
      had = has
    })
  }, [input])
  return (
    <Row gap={1}>
      <Label width={labelWidth}>{label}</Label>
      <Slider
        width={width} showValue={false} min={byRatio ? 0 : min} max={byRatio ? 1 : max} step={step} value={at}
        onChange={(next) => {
          setTyped(null)
          onChange(back(next))
        }}
      />
      <TextField
        ref={field} width={FIELD} maxLength={12} value={typed ?? text} onChange={setTyped}
        // The keyboard is free again after that, such as to play.
        onSubmit={() => {
          take()
          input.focus(null)
        }}
      />
      {start !== undefined && Math.abs(start - value) > 1e-9 ? <Button width={RESET} onClick={() => onChange(start)}>reset</Button> : <Label width={RESET}> </Label>}
    </Row>
  )
}
