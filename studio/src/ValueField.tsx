// The value of a control as text, which can be typed.
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { UiNode } from 'atomic-tui'
import { TextField, useInput } from 'atomic-tui/react'
import { readValue } from './sound.ts'
import { FIELD_STYLE } from './hardware.tsx'

export interface ValueFieldProps {
  width: number
  value: number
  min: number
  max: number
  format(value: number): string
  /** On a dark plate, in every colour scheme. */
  onPlate?: boolean
  onChange(value: number): void
}

export function ValueField({ width, value, min, max, format, onPlate = false, onChange }: ValueFieldProps) {
  const input = useInput()
  const field = useRef<UiNode>(null)
  const shown = format(value)
  // In the middle under a knob.
  const text = onPlate ? shown.padStart(shown.length + Math.floor((width - shown.length) / 2)) : shown
  /** What is in the field while somebody types. */
  const [typed, setTyped] = useState<string | null>(null)
  const take = () => {
    if (typed === null) return
    setTyped(null)
    const number = typed === text ? null : readValue(typed, text)
    if (number !== null) onChange(Math.min(max, Math.max(min, number)))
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
    <TextField
      ref={field} width={width} maxLength={12} value={typed ?? text} onChange={setTyped} {...(onPlate ? { style: FIELD_STYLE } : {})}
      // The keyboard is free again after that, such as to play.
      onSubmit={() => {
        take()
        input.focus(null)
      }}
    />
  )
}
