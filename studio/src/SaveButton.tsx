import { useRef, useState } from 'react'
import type { ListItem, UiNode } from 'atomic-tui'
import { Button, Menu } from 'atomic-tui/react'
import type { FileFormat } from './loops.ts'

const FORMATS: readonly (ListItem & { id: FileFormat; label: string })[] = [
  { id: 'ogg', label: 'ogg: small, for games' },
  { id: 'wav16', label: 'WAV, 16 bits' },
  { id: 'wav24', label: 'WAV, 24 bits' },
]

const WRAP = 'wrap'

/** What a loop or an arrangement can be saved as, and whether its tail is mixed into its start. */
export interface Saving {
  items: readonly ListItem[]
  onSelect(id: string): void
}

/** The items of a menu that saves. `before` goes in front of each format. */
export const savingOf = (isWrapped: boolean, onWrap: (next: boolean) => void, onSave: (format: FileFormat) => void, disabled = false, before = ''): Saving => ({
  items: [
    ...FORMATS.map(({ id, label }) => ({ id, label: `${before}${label}`, disabled })),
    { id: 'line-wrap', separator: true },
    { id: WRAP, label: 'Mix the tail into the start', glyph: isWrapped ? '✓' : ' ' },
  ],
  onSelect(id) {
    if (id === WRAP) onWrap(!isWrapped)
    else onSave(id as FileFormat)
  },
})

export function SaveButton({ disabled, saving }: { disabled: boolean; saving: Saving }) {
  const [open, setOpen] = useState(false)
  const opener = useRef<UiNode>(null)
  return (
    <>
      <Button ref={opener} disabled={disabled} onClick={() => setOpen(true)}> Save as... </Button>
      <Menu open={open} anchor={opener} items={saving.items} onSelect={saving.onSelect} onClose={() => setOpen(false)} />
    </>
  )
}
