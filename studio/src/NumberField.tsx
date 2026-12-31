import { useState } from 'react'
import { Label, Row, TextField } from 'atomic-tui/react'

interface NumberFieldProps {
  label: string
  value: number
  min: number
  max: number
  whole?: boolean
  disabled?: boolean
  onChange(value: number): void
}

/** A field that passes on only numbers that fit, and shows what was typed until then. */
export function NumberField({ label, value, min, max, whole = false, disabled = false, onChange }: NumberFieldProps) {
  const [text, setText] = useState(String(value))
  const [shown, setShown] = useState(value)
  if (shown !== value) {
    setShown(value)
    setText(String(value))
  }
  const edit = (next: string) => {
    setText(next)
    const number = Number(next)
    if (next.trim() === '' || !(number >= min && number <= max) || (whole && !Number.isInteger(number))) return
    setShown(number)
    onChange(number)
  }
  return (
    <Row gap={1}>
      <Label>{label}</Label>
      <TextField disabled={disabled} width={6} maxLength={6} value={text} onChange={edit} onSubmit={() => setText(String(value))} />
    </Row>
  )
}
