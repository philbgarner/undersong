// All windows of this screen in one list: which are open, and where.
import { Button, Checkbox, Dropdown, Row, Text } from 'atomic-tui/react'
import { Dialog } from './frames.ts'
import { EDGES, SCREEN_NAMES, WINDOW_IDS, WINDOW_NAMES, type Edge } from './layout.ts'
import type { Windows } from './windows.tsx'

const FLOATING = 'floating'
const PLACES = [{ id: FLOATING, label: 'floating' }, ...EDGES.map((edge) => ({ id: edge, label: edge }))]
const BUTTONS = [{ id: 'reset', label: 'Reset layout' }, { id: 'close', label: 'Close' }]

export function WindowsDialog({ open, windows, onClose }: { open: boolean; windows: Windows; onClose(): void }) {
  return (
    <Dialog
      open={open} title="Windows" buttons={BUTTONS} width={56} maxWidth={56}
      onSelect={(id) => (id === 'reset' ? windows.reset() : onClose())} onClose={onClose}
    >
      <Text>{`Each screen has its own. These are for ${SCREEN_NAMES[windows.screen]}. ${windows.canDock ? 'To dock a window, drag it to the left, right or bottom edge.' : 'On a small screen they only float.'}`}</Text>
      {WINDOW_IDS.map((id) => {
        const edge = windows.all.find((one) => one.id === id)?.edge
        return (
          <Row key={id} gap={2}>
            <Checkbox width={14} value={windows.isOpen(id)} onChange={(next) => windows.show(id, next)}>{WINDOW_NAMES[id]}</Checkbox>
            <Dropdown width={13} disabled={!windows.canDock} items={PLACES} value={windows.canDock ? (edge ?? FLOATING) : FLOATING} onChange={(next) => windows.place(id, next === FLOATING ? null : (next as Edge))} />
            <Button onClick={() => windows.reset(id)}>Reset</Button>
          </Row>
        )
      })}
    </Dialog>
  )
}
