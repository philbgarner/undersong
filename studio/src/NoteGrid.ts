// The grid that notes are written in: steps from left to right, pitches or drums from top to bottom.
import { defineControl, mixColor, type CellPainter, type Color, type ControlView, type UiNode } from 'atomic-tui'
import { controlComponent } from 'atomic-tui/react'
import type { Note, NoteSpot } from '../../src/synth/index.ts'
import { EFFECT_ITEMS } from './noteEffectItems.ts'
import { createNoteTip } from './noteTip.ts'
import { keyShades } from './shades.ts'
import { SOFT } from './sound.ts'

export interface GridRow {
  pitch: number
  label: string
  /** The first note of the scale, to find one's way by. */
  isRoot: boolean
  /** Not in the scale: its name is dim. */
  isOutside?: boolean
  /** The colour of its key on a piano, which shades the row. Left out: no shade. */
  key?: 'black' | 'white'
}

/** Where in the grid something happened. `shift`: the Shift key was down, or it was the right mouse button. */
export interface GridSpot {
  step: number
  pitch: number
  shift: boolean
}

export interface NoteGridProps {
  rows: readonly GridRow[]
  notes: readonly Note[]
  /** The steps shown, from `from` up to but not including `to`. */
  from: number
  to: number
  /** The columns for the names of the rows. Default GRID_LABEL. */
  labelCols?: number
  /** The columns of one step. */
  cell: number
  stepsPerBeat: number
  stepsPerBar: number
  /** Drums are only hit, so their length isn't shown. */
  isDrums: boolean
  /** A press on the name of a row. */
  onLabel?(pitch: number): void
  /** A press, also with Enter on the marked cell. */
  onPress(spot: GridSpot): void
  /** The mouse went to another cell with the button down. */
  onDrag(spot: GridSpot): void
  /** `cancelled`: something else took the mouse. */
  onRelease(cancelled: boolean): void
  /** Notes that aren't there yet, and the steps they take. They follow the mouse, so the arrow keys are left to the host. */
  ghost?: { from: number; to: number; notes: readonly Note[] } | undefined
  /** The mouse is over a cell with no button down. */
  onHover?(spot: GridSpot): void
  /** The notes that are chosen. While there are any, the arrow keys are left to the host. */
  chosen?: readonly NoteSpot[]
  /** A box that is being drawn, from its first step to its last and from pitch to pitch. */
  box?: { from: number; to: number; pitches: readonly number[] } | null
  /** What to say about a note while the mouse rests on it. */
  tipOf?(note: Note): readonly string[]
  /** Up is above 0. */
  onScroll?(rows: number): void
  /** To the right is above 0. */
  onScrollAcross?(cols: number): void
  /** Longer or shorter, by keyboard. */
  onStretch?(spot: GridSpot, by: number): void
}

interface NoteGridState {
  /** The cell the keyboard is on, counted from the top left. */
  col: number
  row: number
  /** The row the mouse is on, or null. */
  over: number | null
  /** The box about the note the mouse rests on. */
  tip: UiNode | null
}
interface NoteGridStyle {
  text: Color
  root: Color
  empty: Color
  /** Behind every other bar. */
  stripe: Color
  /** Behind the row the mouse is on. */
  over: Color
  overText: Color
  beat: Color
  bar: Color
  note: Color
  soft: Color
  /** The sign of an effect, on a note. */
  sign: Color
  /** Mixed in behind the rows of black and of white keys, and how much. */
  keys: Readonly<Record<'black' | 'white', { color: Color; share: number }>>
  chosen: Color
  ghost: Color
  cursor: Color
}
type View = ControlView<NoteGridProps, NoteGridState, NoteGridStyle>

export const GRID_LABEL = 9
/** How much of its colour is behind the steps a ghost takes. */
const GHOST_AREA = 0.15
/** How much of its colour is behind every other bar, and where the keys are shaded too. */
const STRIPE = { plain: 0.7, keys: 0.3 }

const labelOf = ({ labelCols = GRID_LABEL }: NoteGridProps) => labelCols

function spotAt({ props }: View, x: number, y: number, shift: boolean): GridSpot | null {
  const { rows, from, to, cell } = props
  if (rows.length === 0) return null
  const row = rows[Math.max(0, Math.min(rows.length - 1, y))]
  const step = from + Math.floor((x - labelOf(props)) / cell)
  return row ? { step: Math.max(from, Math.min(to - 1, step)), pitch: row.pitch, shift } : null
}

/** How long the mouse has to rest on a note, in ms. */
const TIP_DELAY = 300

interface TipWatch {
  timer?: ReturnType<typeof setTimeout>
  /** Where the note begins whose box shows, or is about to. After a press: the one that needs none for now. */
  on: Pick<Note, 'step' | 'pitch'> | null
}
const tipWatches = new WeakMap<UiNode, TipWatch>()

const noteIn = ({ notes, isDrums }: NoteGridProps, { step, pitch }: Pick<Note, 'step' | 'pitch'>) =>
  notes.find((note) => note.pitch === pitch && step >= note.step && step < note.step + (isDrums ? 1 : note.length))

/** Where the note with the box is on the screen, or null when that can't be seen. */
function tipArea(c: View, on: Pick<Note, 'step' | 'pitch'>) {
  const { rows, from, to, cell, isDrums } = c.props
  const note = noteIn(c.props, on)
  const row = rows.findIndex(({ pitch }) => pitch === on.pitch)
  if (!note || row < 0) return null
  const { rect, clip } = c.node
  const first = Math.max(from, note.step)
  const last = Math.min(to, note.step + (isDrums ? 1 : note.length))
  const y = rect.y + row
  if (first >= last || y < clip.y || y >= clip.y + clip.rows) return null
  return { x: rect.x + labelOf(c.props) + (first - from) * cell, y, cols: (last - first) * cell, rows: 1 }
}

/** Shows the box of a note after a moment, instead of the one before. */
function setTip(c: View, spot: GridSpot | null, isPressed = false) {
  const watch = tipWatches.get(c.node) ?? { on: null }
  tipWatches.set(c.node, watch)
  const note = spot && !c.props.ghost ? noteIn(c.props, spot) : undefined
  const on = isPressed ? spot : note ? { step: note.step, pitch: note.pitch } : null
  if (!isPressed && on?.step === watch.on?.step && on?.pitch === watch.on?.pitch) return
  clearTimeout(watch.timer)
  watch.on = on
  if (c.state.tip) c.setState({ tip: null })
  if (!on || isPressed || !c.props.tipOf) return
  watch.timer = setTimeout(() => {
    const there = noteIn(c.props, on)
    if (there && c.props.tipOf) c.setState({ tip: createNoteTip({ lines: c.props.tipOf(there), anchor: () => tipArea(c, on) }) })
  }, TIP_DELAY)
}

/** Marks the row the mouse is on. */
function setOver(c: View, over: number | null) {
  if (over !== c.state.over) c.setState({ over })
}

const cursorSpot = (c: View, shift = false) => spotAt(c, labelOf(c.props) + c.state.col * c.props.cell, c.state.row, shift)

function paint(c: View, painter: CellPainter) {
  const { rows, notes, from, to, cell, stepsPerBeat, stepsPerBar, isDrums } = c.props
  const { style } = c
  const names = labelOf(c.props)
  const chosen = new Set(c.props.chosen?.map(({ step, pitch }) => `${step}/${pitch}`))
  rows.forEach(({ pitch, label, isRoot, isOutside, key }, y) => {
    const isOver = y === c.state.over
    if (isOver) painter.fill(0, y, names, 1, ' ', { bg: style.over })
    if (names > 0) painter.text(0, y, label.slice(0, names - 1), { fg: isRoot ? style.root : isOver ? style.overText : isOutside ? style.beat : style.text, ...(isOver ? { bg: style.over } : {}) })
    // Over the shade of the frame, which goes on in it.
    const behindOf = (x: number, isStriped: boolean) => {
      const plain = painter.get(x, y)?.bg ?? style.stripe
      const shade = key && style.keys[key]
      const shaded = shade ? mixColor(plain, shade.color, shade.share) : plain
      return isStriped ? mixColor(shaded, style.stripe, key ? STRIPE.keys : STRIPE.plain) : shaded
    }
    for (let step = from; step < to; step++) {
      const x = names + (step - from) * cell
      const glyph = step % stepsPerBar === 0 ? '│' : step % stepsPerBeat === 0 ? '┊' : '·'
      const fg = step % stepsPerBar === 0 ? style.bar : step % stepsPerBeat === 0 ? style.beat : style.empty
      const isStriped = Math.floor(step / stepsPerBar) % 2 === 1
      const behind = isOver ? { bg: style.over } : isStriped || key ? { bg: behindOf(x, isStriped) } : {}
      painter.put(x, y, glyph, { fg, ...behind })
      if (cell > 1) painter.fill(x + 1, y, cell - 1, 1, ' ', behind)
    }
    for (const note of notes) {
      if (note.pitch !== pitch) continue
      const end = note.step + (isDrums ? 1 : note.length)
      const first = Math.max(from, note.step)
      const last = Math.min(to, end)
      if (first >= last) continue
      const isSoft = note.volume <= SOFT
      const fg = chosen.has(`${note.step}/${pitch}`) ? (isSoft ? mixColor(style.chosen, style.soft, 0.4) : style.chosen) : isSoft ? style.soft : style.note
      // A gap at the end, so that two notes in a row can be told apart.
      const gap = cell > 1 && end <= to ? 1 : 0
      painter.fill(names + (first - from) * cell, y, (last - first) * cell - gap, 1, '█', { fg })
      if (gap) painter.put(names + (last - from) * cell - 1, y, '▌', { fg })
      if (note.effect && note.step >= from) painter.put(names + (first - from) * cell, y, EFFECT_ITEMS[note.effect.kind].sign, { fg: style.sign, bg: fg })
    }
  })
  const { ghost, box } = c.props
  if (box) {
    rows.forEach(({ pitch }, y) => {
      if (!box.pitches.includes(pitch)) return
      for (let x = names + (Math.max(from, box.from) - from) * cell; x < names + (Math.min(to, box.to) - from) * cell; x++) {
        const there = painter.get(x, y)
        if (there) painter.put(x, y, there.glyph, { fg: there.fg, bg: mixColor(there.bg, style.ghost, 0.3) })
      }
    })
  }
  if (ghost) {
    const first = Math.max(from, ghost.from)
    const last = Math.min(to, ghost.to)
    if (first < last) {
      rows.forEach(({ pitch }, y) => {
        // What is there shows through, to place it by.
        for (let x = names + (first - from) * cell; x < names + (last - from) * cell; x++) {
          const there = painter.get(x, y)
          if (there) painter.put(x, y, there.glyph, { fg: there.fg, bg: mixColor(there.bg, style.ghost, GHOST_AREA) })
        }
        for (const note of ghost.notes) {
          const start = Math.max(from, note.step)
          const end = Math.min(to, note.step + (isDrums ? 1 : note.length))
          if (note.pitch !== pitch || start >= end) continue
          painter.fill(names + (start - from) * cell, y, (end - start) * cell - (cell > 1 ? 1 : 0), 1, '▒', { fg: style.ghost, bg: mixColor(painter.get(names + (start - from) * cell, y)?.bg ?? style.ghost, style.ghost, 0.3) })
        }
      })
    }
  } else if (c.focused) {
    const x = names + Math.min(c.state.col, to - from - 1) * cell
    painter.put(x, Math.min(c.state.row, rows.length - 1), '+', { fg: style.cursor })
  }
}

const noteGrid = defineControl<NoteGridProps, NoteGridState, NoteGridStyle>({
  name: 'noteGrid',
  init: () => ({ col: 0, row: 0, over: null, tip: null }),
  style: ({ colors }) => ({
    text: colors.text, root: colors.accent, empty: colors.pressed, stripe: colors.surfaceRaised, over: colors.hover, overText: colors.textStrong, beat: colors.textDim, bar: colors.text, note: colors.good, soft: colors.textDim, sign: colors.surface, ghost: colors.accent, keys: keyShades(colors.surface), chosen: colors.accent,
    cursor: colors.accent,
  }),
  measure: ({ props }) => ({ cols: labelOf(props) + (props.to - props.from) * props.cell, rows: props.rows.length }),
  focusable: () => true,
  paint,
  parts(c) {
    const { tip } = c.state
    const on = tipWatches.get(c.node)?.on
    const note = on && noteIn(c.props, on)
    if (!tip || !note || c.props.ghost || !c.props.tipOf) return []
    // It can change while its box shows, such as by undoing.
    tip.update({ ...tip.props, lines: c.props.tipOf(note) })
    return [tip]
  },
  mounted: (c) => () => setTip(c, null),

  onPointer(c, event) {
    // A finger leaves no mark behind, and a drum that is dragged stays on its own row.
    const isGone = event.type === 'leave' || event.type === 'cancel' || (event.type === 'up' && event.kind === 'touch')
    const y = c.pressed ? Math.max(0, Math.min(c.props.rows.length - 1, event.y)) : event.y
    if (isGone) setOver(c, null)
    else if (!(event.type === 'move' && c.pressed && c.props.isDrums)) setOver(c, y >= 0 && y < c.props.rows.length ? y : null)
    if (event.type === 'down') {
      const outside = event.x < labelOf(c.props) || event.x >= labelOf(c.props) + (c.props.to - c.props.from) * c.props.cell || event.y >= c.props.rows.length
      const spot = spotAt(c, event.x, event.y, event.shift || event.button === 2)
      if (event.button === 0 && spot && c.props.onLabel && event.x < labelOf(c.props) && event.y < c.props.rows.length) {
        c.props.onLabel(spot.pitch)
        return true
      }
      if (event.button === 1 || outside || !spot) return false
      setTip(c, spot, true)
      c.setState({ col: spot.step - c.props.from, row: event.y })
      c.props.onPress(spot)
      return true
    }
    if (event.type === 'move' && c.pressed) {
      const spot = spotAt(c, event.x, event.y, event.shift)
      if (spot) c.props.onDrag(spot)
      return true
    }
    if (event.type === 'move') {
      const isInside = event.x >= labelOf(c.props) && event.x < labelOf(c.props) + (c.props.to - c.props.from) * c.props.cell && event.y >= 0 && event.y < c.props.rows.length
      const spot = isInside ? spotAt(c, event.x, event.y, event.shift) : null
      if (spot) c.props.onHover?.(spot)
      setTip(c, spot)
    }
    if (isGone) setTip(c, null)
    if (event.type === 'up' || event.type === 'cancel') c.props.onRelease(event.type === 'cancel')
    return false
  },

  onWheel(c, event) {
    const across = event.cols || (event.shift ? event.rows : 0)
    if (across !== 0 && c.props.onScrollAcross) {
      setTip(c, null)
      c.props.onScrollAcross(Math.sign(across))
      return true
    }
    if (event.rows === 0 || !c.props.onScroll) return false
    setTip(c, null)
    c.props.onScroll(-event.rows)
    return true
  },

  onKey(c, event) {
    const { from, to, rows, ghost } = c.props
    if (ghost || c.props.chosen?.length) return false
    const { col, row } = c.state
    const sideways = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    const upright = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    const spot = cursorSpot(c, event.shift)
    if (event.ctrl || event.alt || event.meta || !spot) return false
    if (sideways && event.shift) c.props.onStretch?.(spot, sideways)
    else if (sideways) c.setState({ col: Math.max(0, Math.min(to - from - 1, col + sideways)) })
    else if (upright) {
      // Past the edge the pitches move instead.
      if (row + upright < 0 || row + upright >= rows.length) c.props.onScroll?.(-upright)
      else c.setState({ row: row + upright })
    } else if (event.key === 'Enter' || event.key === ' ') {
      c.props.onPress(spot)
      c.props.onRelease(false)
    } else return false
    return true
  },
})

export const NoteGrid = controlComponent(noteGrid)
