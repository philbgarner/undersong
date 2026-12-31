import { useCallback } from 'react'
import type { CellPainter, ListItem } from 'atomic-tui'
import { Button, Column, Draw, Label, List, RadioGroup, Row } from 'atomic-tui/react'
import { Dialog, Panel } from './frames.ts'
import { MODES, SCHEMES, type Mode, type Palette } from './palettes.ts'
import type { Colours } from './themes.ts'

const TITLES: Readonly<Record<Mode, string>> = { dark: 'In dark mode', light: 'In light mode' }
const MODE_ITEMS: ListItem[] = [
  { id: 'dark', label: 'Dark mode' },
  { id: 'light', label: 'Light mode' },
]
const ITEMS: Readonly<Record<Mode, ListItem[]>> = {
  dark: SCHEMES.dark.map(({ id, name }) => ({ id, label: name })),
  light: SCHEMES.light.map(({ id, name }) => ({ id, label: name })),
}

/** A scheme in its own colours, so that the one for the other mode can be seen too. */
function Preview({ palette: p }: { palette: Palette }) {
  const draw = useCallback(
    (painter: CellPainter) => {
      painter.box(0, 0, painter.cols, painter.rows, { border: 'single', fg: p.border, bg: p.surface, fill: ' ' })
      painter.text(2, 0, ' Title ', { fg: p.title, bg: p.surface })
      painter.text(2, 1, 'Text', { fg: p.text, bg: p.surface })
      painter.text(7, 1, 'dim', { fg: p.textDim, bg: p.surface })
      painter.text(11, 1, '■■■■', { fg: p.good, bg: p.surface })
      painter.text(15, 1, '■■', { fg: p.hover, bg: p.surface })
      painter.text(2, 2, ' Button ', { fg: p.text, bg: p.surfaceRaised })
      painter.text(11, 2, ' Active ', { fg: p.accentText, bg: p.accent })
    },
    [p],
  )
  return <Draw width="fill" height={4} draw={draw} />
}

/** Everything applies at once. The screen behind it isn't dimmed, to show how it looks. */
export function ThemesDialog({ open, onClose, colours }: { open: boolean; onClose(): void; colours: Colours }) {
  return (
    <Dialog open={open} title="Themes" dim={false} maxWidth={60} onClose={onClose}>
      <Row gap={2}>
        <Label>Use</Label>
        <RadioGroup direction="row" items={MODE_ITEMS} value={colours.mode} onChange={(id) => colours.setMode(id as Mode)} />
      </Row>
      <Row gap={2}>
        {MODES.map((mode) => (
          <Panel key={mode} title={TITLES[mode]} width={25}>
            <Column gap={1} align="stretch">
              <List items={ITEMS[mode]} value={colours.chosen[mode].id} onChange={(id) => colours.choose(mode, id)} />
              <Preview palette={colours.chosen[mode].palette} />
            </Column>
          </Panel>
        ))}
      </Row>
      <Button alignSelf="end" onClick={onClose}> Close </Button>
    </Dialog>
  )
}
