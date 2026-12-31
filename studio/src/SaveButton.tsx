import { useRef, useState } from 'react'
import type { ListItem, UiNode } from 'atomic-tui'
import { Button, Menu } from 'atomic-tui/react'
import type { FileFormat } from './loops.ts'

/** What a loop or an arrangement can be saved as. */
export const FORMATS: readonly (ListItem & { id: FileFormat; label: string })[] = [
  { id: 'ogg', label: 'ogg: small, for games' },
  { id: 'wav16', label: 'WAV, 16 bits' },
  { id: 'wav24', label: 'WAV, 24 bits' },
]

export function SaveButton({ disabled, onSave }: { disabled: boolean; onSave(format: FileFormat): void }) {
  const [open, setOpen] = useState(false)
  const opener = useRef<UiNode>(null)
  return (
    <>
      <Button ref={opener} disabled={disabled} onClick={() => setOpen(true)}> Save as... </Button>
      <Menu open={open} anchor={opener} items={FORMATS} onSelect={(id) => onSave(id as FileFormat)} onClose={() => setOpen(false)} />
    </>
  )
}
