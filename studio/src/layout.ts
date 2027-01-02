// Where the windows of a screen are. They float over it, or they are docked: then the screen makes room for them. Plain data.
import { ROOMY_COLS, ROOMY_ROWS } from './fontSize.ts'

export const WINDOW_IDS = ['scope', 'mixer', 'effects', 'synth', 'keyboard', 'log'] as const
export type WindowId = (typeof WINDOW_IDS)[number]
export const WINDOW_NAMES: Readonly<Record<WindowId, string>> = { scope: 'Scope', mixer: 'Mixer', effects: 'Effects', synth: 'Synth', keyboard: 'Keyboard', log: 'Log' }

/** Each has a layout of its own. */
export type Screen = 'main' | 'notes' | 'drums' | 'arrangement' | 'audio'
export const SCREEN_NAMES: Readonly<Record<Screen, string>> = {
  main: 'the main screen', notes: 'the notes', drums: 'the drums', arrangement: 'arrangements', audio: 'loops from audio',
}
export const EDGES = ['left', 'right', 'bottom'] as const
export type Edge = (typeof EDGES)[number]

export interface Rect { x: number; y: number; cols: number; rows: number }
/** The rectangle is where it floats, also while it is docked. */
export interface Placed extends Rect {
  id: WindowId
  isOpen: boolean
  edge: Edge | null
}
export interface Layout {
  /** Those on one edge are next to each other in this order. */
  windows: readonly Placed[]
  /** How deep the docks are. */
  docks: Readonly<Record<Edge, number>>
}

/** The menu bar. */
const TOP = 1
/** At least so much is left for the screen between the docks. */
const ROOM = { cols: 64, rows: 24 }
export const LEAST = { cols: 24, rows: 6 }
/** This close to an edge, a window is docked there. */
const NEAR = { cols: 2, rows: 2 }

const SIZES: Readonly<Record<WindowId, readonly [cols: number, rows: number]>> = {
  scope: [52, 15], mixer: [66, 14], effects: [82, 21], synth: [84, 30], keyboard: [82, 12], log: [60, 10],
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(Math.max(min, max), value))

/** Docks squeeze the screen, so a small one has none. */
export const hasDocks = (cols: number, rows: number) => cols >= ROOMY_COLS && rows >= ROOMY_ROWS

/** What a screen begins with. */
export function firstLayout(screen: Screen, isSmall: boolean): Layout {
  return {
    windows: WINDOW_IDS.map((id, i) => {
      const [cols, rows] = SIZES[id]
      const isOpen = id === 'log' && screen === 'main' && !isSmall
      return { id, isOpen, edge: isOpen ? 'bottom' : null, x: isSmall ? 1 : 8 + i * 4, y: isSmall ? 2 : 4 + i * 2, cols, rows }
    }),
    docks: { left: 40, right: 40, bottom: 9 },
  }
}

const windowIn = ({ windows }: Layout, id: WindowId) => windows.find((one) => one.id === id) as Placed
const change = (layout: Layout, id: WindowId, part: Partial<Placed>): Layout => ({ ...layout, windows: layout.windows.map((one) => (one.id === id ? { ...one, ...part } : one)) })

export const isOpenIn = (layout: Layout, id: WindowId) => windowIn(layout, id).isOpen
export const showIn = (layout: Layout, id: WindowId, isOpen: boolean) => change(layout, id, { isOpen })
export const floatIn = (layout: Layout, id: WindowId, x: number, y: number) => change(layout, id, { edge: null, x, y })
export const sizeIn = (layout: Layout, id: WindowId, cols: number, rows: number) => change(layout, id, { cols, rows })

/** Behind those that are on that edge already. An empty edge gets as deep as the window is. */
export function dockIn(layout: Layout, id: WindowId, edge: Edge): Layout {
  const one = windowIn(layout, id)
  const isEmpty = !layout.windows.some((other) => other.isOpen && other.edge === edge)
  return {
    windows: one.edge === edge ? layout.windows : [...layout.windows.filter((other) => other !== one), { ...one, edge }],
    docks: isEmpty ? { ...layout.docks, [edge]: edge === 'bottom' ? one.rows : one.cols } : layout.docks,
  }
}

export const deepen = (layout: Layout, edge: Edge, depth: number): Layout => ({ ...layout, docks: { ...layout.docks, [edge]: Math.max(edge === 'bottom' ? LEAST.rows : LEAST.cols, depth) } })

/** The edge that a window is docked at when it is dropped with the pointer here. */
export function edgeAt(col: number, row: number, cols: number, rows: number): Edge | null {
  if (!hasDocks(cols, rows)) return null
  if (col < NEAR.cols) return 'left'
  if (col >= cols - NEAR.cols) return 'right'
  return row >= rows - NEAR.rows ? 'bottom' : null
}

/** A line between a dock and the screen, to drag. */
export interface Split extends Rect { edge: Edge; depth: number }
export interface Arranged {
  /** Of the open windows. */
  places: ReadonlyMap<WindowId, Rect & { edge: Edge | null }>
  /** What is left for the screen, with the menu bar above it. */
  room: Rect
  splits: readonly Split[]
}

/** Puts everything where it goes on a screen of this size. */
export function arrange({ windows, docks }: Layout, cols: number, rows: number): Arranged {
  const canDock = hasDocks(cols, rows)
  const spare = cols - ROOM.cols - 2
  const isAt = (edge: Edge) => (one: Placed) => one.isOpen && one.edge === edge
  // Where there isn't room for two sides, those on the right float.
  const hasRight = canDock && windows.some(isAt('right')) && (spare >= 2 * LEAST.cols || !windows.some(isAt('left')))
  const on = (edge: Edge) => (canDock && (edge !== 'right' || hasRight) ? windows.filter(isAt(edge)) : [])
  const left = on('left').length > 0 ? clamp(docks.left, LEAST.cols, spare - (hasRight ? LEAST.cols : 0)) : 0
  const right = hasRight ? clamp(docks.right, LEAST.cols, spare - left) : 0
  const bottom = on('bottom').length > 0 ? clamp(docks.bottom, LEAST.rows, rows - TOP - ROOM.rows - 1) : 0
  const places = new Map<WindowId, Rect & { edge: Edge | null }>()
  /** Next to each other, each with as much of the length as the others. */
  const share = (edge: Edge, length: number, rectOf: (from: number, to: number) => Rect) => {
    const all = on(edge)
    all.forEach(({ id }, i) => places.set(id, { ...rectOf(Math.round((i * length) / all.length), Math.round(((i + 1) * length) / all.length)), edge }))
  }
  // The sides go all the way down, and the bottom is between them.
  share('left', rows - TOP, (from, to) => ({ x: 0, y: TOP + from, cols: left, rows: to - from }))
  share('right', rows - TOP, (from, to) => ({ x: cols - right, y: TOP + from, cols: right, rows: to - from }))
  const [first, last] = [left && left + 1, cols - (right && right + 1)]
  share('bottom', last - first, (from, to) => ({ x: first + from, y: rows - bottom, cols: to - from, rows: bottom }))
  for (const one of windows) {
    if (!one.isOpen || places.has(one.id)) continue
    const size = { cols: Math.min(one.cols, cols), rows: Math.min(one.rows, rows - TOP) }
    places.set(one.id, { ...size, x: clamp(one.x, 0, cols - size.cols), y: clamp(one.y, TOP, rows - size.rows), edge: null })
  }
  const roomRows = rows - TOP - (bottom && bottom + 1)
  const splits: Split[] = []
  if (left) splits.push({ edge: 'left', depth: left, x: left, y: TOP, cols: 1, rows: rows - TOP })
  if (right) splits.push({ edge: 'right', depth: right, x: cols - right - 1, y: TOP, cols: 1, rows: rows - TOP })
  if (bottom) splits.push({ edge: 'bottom', depth: bottom, x: first, y: rows - bottom - 1, cols: last - first, rows: 1 })
  return { places, room: { x: first, y: TOP, cols: last - first, rows: roomRows }, splits }
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** A layout as the browser has kept it. What can't be read is as it is at first. */
export function readLayout(value: unknown, first: Layout): Layout {
  const { windows, docks } = (value ?? {}) as { windows?: unknown; docks?: Record<string, unknown> }
  if (!Array.isArray(windows)) return first
  const known = (windows as Partial<Placed>[]).flatMap((one) => {
    const plain = first.windows.find(({ id }) => id === one?.id)
    if (!plain) return []
    const sizes = Object.fromEntries((['x', 'y', 'cols', 'rows'] as const).map((key) => [key, isNumber(one[key]) ? Math.round(one[key]) : plain[key]])) as unknown as Rect
    return [{ ...sizes, cols: Math.max(LEAST.cols, sizes.cols), rows: Math.max(LEAST.rows, sizes.rows), id: plain.id, isOpen: one.isOpen === true, edge: EDGES.find((edge) => edge === one.edge) ?? null }]
  })
  const unique = known.filter((one, i) => known.findIndex(({ id }) => id === one.id) === i)
  return {
    windows: [...unique, ...first.windows.filter(({ id }) => !unique.some((one) => one.id === id))],
    docks: Object.fromEntries(EDGES.map((edge) => [edge, isNumber(docks?.[edge]) ? docks[edge] : first.docks[edge]])) as Record<Edge, number>,
  }
}
