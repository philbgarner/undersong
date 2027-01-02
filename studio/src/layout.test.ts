import { describe, expect, it } from 'vitest'
import { arrange, deepen, dockIn, edgeAt, firstLayout, floatIn, isOpenIn, readLayout, showIn, WINDOW_IDS, type Edge, type Layout, type Rect } from './layout.ts'

const [COLS, ROWS] = [144, 60]
const none = WINDOW_IDS.reduce((layout, id) => showIn(layout, id, false), firstLayout('main', false))
const docked = (...all: [Parameters<typeof dockIn>[1], Edge][]): Layout => all.reduce((layout, [id, edge]) => showIn(dockIn(layout, id, edge), id, true), none)
const cells = ({ cols, rows }: Rect) => cols * rows
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.cols && b.x < a.x + a.cols && a.y < b.y + b.rows && b.y < a.y + a.rows

describe('docked windows', () => {
  it('leave no gap and never overlap, wherever they are', () => {
    const layout = docked(['scope', 'left'], ['mixer', 'left'], ['synth', 'right'], ['log', 'bottom'], ['keyboard', 'bottom'])
    for (const [cols, rows] of [[COLS, ROWS], [120, 36], [233, 91]] as const) {
      const { places, room, splits } = arrange(layout, cols, rows)
      const all: Rect[] = [...places.values(), room, ...splits]
      expect(all.reduce((sum, one) => sum + cells(one), 0)).toBe(cols * (rows - 1))
      expect(all.some((one, i) => all.some((other, j) => i < j && overlaps(one, other)))).toBe(false)
      expect([room.cols >= 64, room.rows >= 24]).toEqual([true, true])
    }
  })

  it('give the screen all of it when there are none', () => {
    expect(arrange(none, COLS, ROWS)).toMatchObject({ room: { x: 0, y: 1, cols: COLS, rows: ROWS - 1 }, splits: [] })
  })

  it('float where the screen is too small for docks', () => {
    const { places, room } = arrange(docked(['synth', 'left']), 80, 30)
    expect(places.get('synth')).toMatchObject({ edge: null, x: 0, cols: 80, rows: 29 })
    expect(room.cols).toBe(80)
    expect(edgeAt(0, 10, 80, 30)).toBeNull()
  })

  it('have only one side where there is no room for two', () => {
    const { places, room } = arrange(docked(['scope', 'left'], ['mixer', 'right']), 100, 40)
    expect([places.get('scope')?.edge, places.get('mixer')?.edge, room.cols >= 64]).toEqual(['left', null, true])
  })

  it('can be made deeper, but not too deep', () => {
    const layout = docked(['scope', 'right'])
    expect(arrange(deepen(layout, 'right', 30), COLS, ROWS).room.cols).toBe(COLS - 31)
    expect(arrange(deepen(layout, 'right', 999), COLS, ROWS).room.cols).toBeGreaterThanOrEqual(64)
    expect(arrange(deepen(layout, 'right', -5), COLS, ROWS).places.get('scope')?.cols).toBe(24)
  })

  it('go to an edge that the pointer is at, and back to floating', () => {
    expect([edgeAt(1, 20, COLS, ROWS), edgeAt(143, 20, COLS, ROWS), edgeAt(50, 59, COLS, ROWS), edgeAt(50, 20, COLS, ROWS)]).toEqual(['left', 'right', 'bottom', null])
    const layout = floatIn(docked(['scope', 'left']), 'scope', 30, 9)
    expect(arrange(layout, COLS, ROWS).places.get('scope')).toMatchObject({ edge: null, x: 30, y: 9 })
  })
})

describe('a layout that was kept', () => {
  it('comes back the same', () => {
    const layout = docked(['scope', 'left'], ['log', 'bottom'])
    expect(readLayout(JSON.parse(JSON.stringify(layout)), firstLayout('main', false))).toEqual(layout)
  })

  it('is mended where it is broken', () => {
    const first = firstLayout('main', false)
    expect(readLayout('nonsense', first)).toBe(first)
    const mended = readLayout({ windows: [null, { id: 'scope', isOpen: true, edge: 'top', x: 'a', cols: -4 }, { id: 'scope' }, { id: 'other' }], docks: { left: null } }, first)
    expect(mended.windows.map(({ id }) => id).sort()).toEqual([...WINDOW_IDS].sort())
    expect(isOpenIn(mended, 'scope')).toBe(true)
    expect(mended.windows[0]).toMatchObject({ edge: null, cols: 24 })
    expect(mended.docks).toEqual(first.docks)
  })
})
