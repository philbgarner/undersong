// A menu bar as in a DOS program. Click a title or press Alt and its first letter; F10 opens the first. While a menu is
// open, Left and Right, or the mouse over another title, go to the next one.
import { useCallback, useEffect, useEffectEvent, useMemo, useState, type ReactNode, type RefObject } from 'react'
import { anchorRect, type CellPainter, type ListItem, type UiNode } from 'atomic-tui'
import { Button, Draw, Label, Menu, Row, Spacer, Stack, useShortcut, useTheme, useTui } from 'atomic-tui/react'

export interface BarMenu {
  /** Its first letter opens it, so no two may start with the same. */
  title: string
  items: readonly ListItem[]
}

export interface MenuBarProps {
  /** Always the same number of them. */
  menus: readonly BarMenu[]
  onSelect(id: string): void
  /** At the right end. */
  status: string
  /** Before that. */
  children?: ReactNode
}

/** What the open menu bar does with the keys and the mouse. */
let watcher: { key(event: KeyboardEvent): void; move(event: MouseEvent): void } | null = null
// The UI keeps these events from every listener that comes after its own, so these are added when the page loads.
window.addEventListener('keydown', (event) => watcher?.key(event), true)
window.addEventListener('pointermove', (event) => watcher?.move(event), true)

type Anchor = RefObject<UiNode | null>

function Title({ title, anchor, open, onOpen }: { title: string; anchor: Anchor; open: boolean; onOpen(): void }) {
  const { colors } = useTheme()
  useShortcut(`Alt+${title[0]}`, onOpen)
  const label = useMemo(
    () => [' ', { text: title.slice(0, 1), fg: open ? colors.accentText : colors.accent }, `${title.slice(1)} `],
    [title, open, colors],
  )
  const style = useMemo(() => (open ? { background: colors.accent, text: colors.accentText } : undefined), [open, colors])
  return (
    <Button ref={anchor} label={label} style={style} onClick={onOpen} />
  )
}

export function MenuBar({ menus, onSelect, status, children }: MenuBarProps) {
  const tui = useTui()
  const { colors } = useTheme()
  const [open, setOpen] = useState<number | null>(null)
  const [anchors] = useState<readonly Anchor[]>(() => menus.map(() => ({ current: null })))
  useShortcut('F10', () => setOpen(0))

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (step !== 0 && open !== null) setOpen((open + step + menus.length) % menus.length)
  })
  const onMove = useEffectEvent((event: MouseEvent) => {
    const cell = tui.renderer.clientToCell(event.clientX, event.clientY)
    if (!cell) return
    const over = anchors.findIndex((anchor) => {
      const rect = anchorRect(anchor)
      return rect && cell.y === rect.y && cell.x >= rect.x && cell.x < rect.x + rect.cols
    })
    if (over >= 0) setOpen(over)
  })
  const isOpen = open !== null
  useEffect(() => {
    if (!isOpen) return
    const mine = { key: (event: KeyboardEvent) => onKey(event), move: (event: MouseEvent) => onMove(event) }
    watcher = mine
    return () => {
      if (watcher === mine) watcher = null
    }
  }, [isOpen])

  const background = useCallback(
    (painter: CellPainter) => painter.fill(0, 0, painter.cols, 1, ' ', { bg: colors.surfaceRaised }),
    [colors],
  )
  return (
    <Stack width="fill" height={1}>
      <Draw width="fill" height={1} draw={background} />
      <Row width="fill">
        {menus.map(({ title }, i) => (
          <Title key={title} title={title} anchor={anchors[i]!} open={open === i} onOpen={() => setOpen(i)} />
        ))}
        <Spacer />
        {children}
        <Label>{` ${status} `}</Label>
      </Row>
      {menus.map(({ title, items }, i) => (
        <Menu
          key={title}
          open={open === i}
          anchor={anchors[i]!}
          items={items}
          onSelect={onSelect}
          onClose={() => setOpen((old) => (old === i ? null : old))}
        />
      ))}
    </Stack>
  )
}
