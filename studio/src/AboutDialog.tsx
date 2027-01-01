// The splash: what this is, who made it, and what is new. It opens by itself once after each update.
import { useState } from 'react'
import type { RichText } from 'atomic-tui'
import { Column, Label, Scroll, Text, useGrid, useTheme } from 'atomic-tui/react'
import { version } from '../../package.json'
import { UPDATES } from './changes.ts'
import { Dialog } from './frames.ts'
import { useStored } from './useStored.ts'

const TITLE = [
  '█  █ █▄  █ █▀▀▄ █▀▀▀ █▀▀▄ ▄▀▀▀ ▄▀▀▄ █▄  █ ▄▀▀▀',
  '█  █ █ █ █ █  █ █▀▀  █▄▄▀ ▀▀▀▄ █  █ █ █ █ █ ▀█',
  '▀▄▄▀ █  ▀█ █▄▄▀ █▄▄▄ █  █ ▄▄▄▀ ▀▄▄▀ █  ▀█ ▀▄▄█',
]
const linkTo = (href: string) => ({ text: href, href })
const ABOUT: RichText = [`undersong studio, version ${version}

Adaptive music for web games. MIT licence.

Created by GiriuDvasios (`, linkTo('https://www.youtube.com/@DRVRNOID'), `)
and philbgarner (`, linkTo('https://github.com/philbgarner/'), `)

Font: IBM VGA 9x16 from the Ultimate Oldschool PC Font Pack by VileR (int10h.org), CC BY-SA 4.0.`]
const CHANGES = UPDATES.map(({ title, changes }) => [title, ...changes.map((change) => `■ ${change}`)].join('\n\n')).join('\n\n\n')
const CLOSE = [{ id: 'close', label: 'Close' }]

const WIDTH = 78
/** The frame of the dialog and its buttons, and what is above the list of changes. */
const FRAME_ROWS = 8
const ABOVE_ROWS = 18
const LIST_ROWS = { min: 6, max: 16 }

/** Whether the splash is open. At the start it is, until this browser has shown the latest update. */
export function useAbout() {
  const [latest] = UPDATES
  const [seen, setSeen] = useStored('seen-update', [latest.id, 'none'], 'none')
  const [open, setOpen] = useState(seen !== latest.id)
  return {
    open,
    show: () => setOpen(true),
    close() {
      setOpen(false)
      setSeen(latest.id)
    },
  }
}

export function AboutDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { cols, rows } = useGrid()
  const { colors } = useTheme()
  const width = Math.min(WIDTH, cols - 2)
  const heading = { text: colors.accent }
  const listRows = Math.min(LIST_ROWS.max, rows - FRAME_ROWS - ABOVE_ROWS)
  const top = (
    <>
      <Column>{['', ...TITLE].map((line, y) => <Label key={y} style={heading}>{line}</Label>)}</Column>
      <Text text={ABOUT} />
      <Label style={heading}>What's changed</Label>
    </>
  )
  return (
    <Dialog open={open} title="About" width={width} maxWidth={WIDTH} buttons={CLOSE} onSelect={onClose} onClose={onClose}>
      {listRows >= LIST_ROWS.min ? (
        <>
          {top}
          <Scroll height={listRows}><Text>{CHANGES}</Text></Scroll>
        </>
      ) : (
        // No room for a list of its own, so all of it scrolls.
        <Scroll height={Math.max(4, rows - FRAME_ROWS)} gap={1}>
          {top}
          <Text>{CHANGES}</Text>
        </Scroll>
      )}
    </Dialog>
  )
}
