// The windows over the screen: where they are, dragging them to an edge, and keeping all that in the browser.
import { createContext, use, useMemo, useRef, useState, type ReactNode } from 'react'
import { defineControl, LAYER_ORDER, type CellPainter, type Color } from 'atomic-tui'
import { Column, controlComponent, Row, useGrid } from 'atomic-tui/react'
import {
  arrange, deepen, dockIn, edgeAt, firstLayout, floatIn, hasDocks, isOpenIn, LEAST, readLayout, showIn, sizeIn, WINDOW_NAMES, type Arranged, type Edge, type Layout, type Placed, type Rect, type Screen, type Split, type WindowId,
} from './layout.ts'
import { Window } from './frames.ts'

const KEY = 'undersong-studio.layouts'

/** By the screen they belong to. A small window of the browser has others than a large one. */
type Layouts = Readonly<Record<string, unknown>>

function readAll(): Layouts {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return typeof all === 'object' && all !== null ? (all as Layouts) : {}
  } catch {
    return {}
  }
}

export interface Windows {
  screen: Screen
  isOpen(id: WindowId): boolean
  show(id: WindowId, isOpen: boolean): void
  /** All of them, for the list. */
  all: readonly Placed[]
  canDock: boolean
  /** Null: it floats. */
  place(id: WindowId, edge: Edge | null): void
  /** As it was at first. */
  reset(id?: WindowId): void
  move(id: WindowId, x: number, y: number): void
  size(id: WindowId, cols: number, rows: number): void
  deepen(edge: Edge, depth: number): void
  arranged: Arranged
  /** Where a window would go that is dragged now. */
  light: Rect | null
  setLight(id: WindowId, edge: Edge | null): void
}

const WindowsContext = createContext<Windows | null>(null)
export const WindowsProvider = WindowsContext.Provider
export function useWindows(): Windows {
  const windows = use(WindowsContext)
  if (!windows) throw new Error('There are no windows here')
  return windows
}

/** The windows of the screen that is shown. */
export function useLayouts(screen: Screen): Windows {
  const { cols, rows } = useGrid()
  const canDock = hasDocks(cols, rows)
  const key = canDock ? screen : `${screen}-small`
  const [layouts, setLayouts] = useState(readAll)
  const [aim, setAim] = useState<{ id: WindowId; edge: Edge } | null>(null)
  const first = useMemo(() => firstLayout(screen, !canDock), [screen, canDock])
  const layout = useMemo(() => readLayout(layouts[key], first), [layouts, key, first])
  const arranged = useMemo(() => arrange(layout, cols, rows), [layout, cols, rows])
  const target = aim && arrange(dockIn(layout, aim.id, aim.edge), cols, rows).places.get(aim.id)
  const change = (next: Layout) => {
    const all = { ...layouts, [key]: next }
    setLayouts(all)
    try {
      localStorage.setItem(KEY, JSON.stringify(all))
    } catch {
      // Then it lasts until the page is closed.
    }
  }
  return {
    screen,
    isOpen: (id) => isOpenIn(layout, id),
    show: (id, isOpen) => change(showIn(layout, id, isOpen)),
    all: layout.windows,
    canDock,
    place(id, edge) {
      const now = layout.windows.find((one) => one.id === id)
      change(edge ? dockIn(layout, id, edge) : floatIn(layout, id, now?.x ?? 0, now?.y ?? 0))
    },
    reset: (id) => change(id ? { ...layout, windows: layout.windows.map((one) => (one.id === id ? first.windows.find((other) => other.id === id) ?? one : one)) } : first),
    move: (id, x, y) => change(floatIn(layout, id, x, y)),
    size: (id, width, height) => change(sizeIn(layout, id, width, height)),
    deepen: (edge, depth) => change(deepen(layout, edge, depth)),
    arranged,
    light: target?.edge ? target : null,
    setLight: (id, edge) => setAim((old) => (edge === null ? null : old?.id === id && old.edge === edge ? old : { id, edge })),
  }
}

/** What a screen has for itself, in cells. The rows have the menu bar in them, as those of the whole grid do. */
export const RoomContext = createContext<{ cols: number; rows: number } | null>(null)
export function useRoom(): { cols: number; rows: number } {
  const grid = useGrid()
  return use(RoomContext) ?? grid
}

interface StudioWindowProps {
  id: WindowId
  /** What it is about, after its name. */
  about?: string | undefined
  /** Gets the cells there are inside. */
  children(inside: { cols: number; rows: number }): ReactNode
}

/** One of the windows, while it is open. */
export function StudioWindow({ id, about, children }: StudioWindowProps) {
  const windows = useWindows()
  const grid = useGrid()
  const pointer = useRef<{ col: number; row: number } | null>(null)
  const place = windows.arranged.places.get(id)
  if (!place) return null
  const { x, y, cols, rows, edge } = place
  return (
    <Window
      title={about ? `${WINDOW_NAMES[id]}: ${about}` : WINDOW_NAMES[id]} at="top-left" x={x} y={y} width={cols} height={rows} resizable={edge === null} minWidth={LEAST.cols} minHeight={LEAST.rows}
      onClose={() => windows.show(id, false)}
      onDrag={(spot) => {
        if (spot) pointer.current = { col: spot.col, row: spot.row }
        windows.setLight(id, spot && edgeAt(spot.col, spot.row, grid.cols, grid.rows))
      }}
      onMove={(toX, toY) => {
        const at = pointer.current
        const target = at && edgeAt(at.col, at.row, grid.cols, grid.rows)
        if (target) {
          windows.place(id, target)
          return false
        }
        if (edge === null) {
          windows.move(id, toX, toY)
          return
        }
        // It gets its own size back, under the pointer.
        const own = windows.all.find((one) => one.id === id)
        windows.move(id, Math.max(0, Math.min(grid.cols - (own?.cols ?? cols), (at?.col ?? toX) - Math.floor((own?.cols ?? cols) / 2))), Math.max(1, at?.row ?? toY))
        return false
      }}
      onResize={(width, height) => windows.size(id, width, height)}
    >
      {children({ cols: cols - 2, rows: rows - 2 })}
    </Window>
  )
}

interface LightStyle { color: Color; frame: Color }
const LightControl = controlComponent(defineControl<object, undefined, LightStyle>({
  name: 'dockLight',
  // Over the windows that are docked there already.
  layer: LAYER_ORDER.window + 50,
  style: ({ colors }) => ({ color: colors.accent, frame: colors.textStrong }),
  paint: ({ cols, rows, style }, painter: CellPainter) => painter.box(0, 0, cols, rows, { border: 'double', fg: style.frame, bg: style.color, fill: ' ' }),
  layerAdded: (_, layer) => void layer.set({ opacity: 0.4 }),
}))

/** Lights up the place that a window would take. */
export function DockLight() {
  const { light } = useWindows()
  return light && <LightControl key={`${light.x} ${light.y} ${light.cols} ${light.rows}`} at="top-left" passThrough x={light.x} y={light.y} width={light.cols} height={light.rows} />
}

interface SplitProps { edge: Edge; depth: number; onDepth(depth: number): void }
const SplitControl = controlComponent(defineControl<SplitProps, { from: number; depth: number } | { from: null }, { line: Color; hot: Color; background: Color }>({
  name: 'dockSplit',
  init: () => ({ from: null }),
  style: ({ colors }) => ({ line: colors.border, hot: colors.accent, background: colors.surface }),
  paint(c, painter) {
    const isHot = c.hovered || c.pressed
    const glyph = c.props.edge === 'bottom' ? (isHot ? '━' : '─') : isHot ? '┃' : '│'
    painter.fill(0, 0, c.cols, c.rows, glyph, { fg: isHot ? c.style.hot : c.style.line, bg: c.style.background })
  },
  cursor: ({ props }) => (props.edge === 'bottom' ? 'ns-resize' : 'ew-resize'),
  onPointer(c, event) {
    const at = c.props.edge === 'bottom' ? event.row : event.col
    if (event.type === 'down' && event.button === 0) {
      c.setState({ from: at, depth: c.props.depth })
      return true
    }
    const { state } = c
    if (event.type === 'move' && state.from !== null && c.pressed) {
      const depth = state.depth + (at - state.from) * (c.props.edge === 'left' ? 1 : -1)
      if (depth !== c.props.depth) c.props.onDepth(depth)
      return true
    }
    if (event.type === 'up' || event.type === 'cancel') c.setState({ from: null })
    return false
  },
}))

/** The screen in the middle, with the room around it that the docks take. */
export function DockedRoom({ children }: { children: ReactNode }) {
  const { arranged: { room, splits }, deepen: setDepth } = useWindows()
  const { cols } = useGrid()
  const split = (edge: Edge) => splits.find((one: Split) => one.edge === edge)
  const bar = (edge: Edge) => {
    const one = split(edge)
    return one && <SplitControl edge={edge} depth={one.depth} width={one.cols} height={one.rows} onDepth={(depth) => setDepth(edge, depth)} />
  }
  const [left, right] = [split('left'), split('right')]
  const size = useMemo(() => ({ cols: room.cols, rows: room.rows + 1 }), [room])
  return (
    <Row width={cols} height="fill" align="start">
      {left && <Row width={left.depth} />}
      {bar('left')}
      <RoomContext value={size}>
        <Column width={room.cols} height="fill">
          <Column width={room.cols} height={room.rows} align="stretch">{children}</Column>
          {bar('bottom')}
        </Column>
      </RoomContext>
      {bar('right')}
      {right && <Row width={right.depth} />}
    </Row>
  )
}
