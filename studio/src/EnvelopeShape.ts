// The volume of a note over time, as a picture whose corners can be dragged. Times go by ratios, so that short ones have room too.
import { defineControl, type CellPainter, type Color, type ControlView } from 'atomic-tui'
import { controlComponent } from 'atomic-tui/react'
import { fromSlider, toSlider, type Envelope } from './sound.ts'

const TIMES = {
  attack: { key: 'attack', byRatio: true },
  decay: { key: 'decay', byRatio: true },
  release: { key: 'release', byRatio: true },
} as const

/** The corners: the loudest point, where the fall ends, and the end of the note. */
type Corner = 0 | 1 | 2
const CORNERS: readonly Corner[] = [0, 1, 2]
/** Of the width: how long a note is held after its fall. */
const HOLD = 0.1
const KEY_STEP = 0.03

export interface EnvelopeShapeProps {
  envelope: Envelope
  onChange(change: Partial<Envelope>): void
  /** The mouse button went up, or a key changed something. */
  onRelease(): void
}
interface EnvelopeState {
  corner: Corner
}
interface EnvelopeStyle {
  fill: Color
  corner: Color
  active: Color
  base: Color
}
type View = ControlView<EnvelopeShapeProps, EnvelopeState, EnvelopeStyle>

/** The columns where the corners are, and where the held part ends. */
function layout(envelope: Envelope, cols: number) {
  const room = ((cols - 1) * (1 - HOLD)) / 3
  const wide = (key: keyof typeof TIMES) => toSlider(TIMES[key], envelope[key]) * room
  const top = wide('attack')
  const fallen = top + wide('decay')
  const held = fallen + (cols - 1) * HOLD
  return { room, top, fallen, held, end: held + wide('release') }
}

function levelAt(envelope: Envelope, at: ReturnType<typeof layout>, x: number): number {
  const { sustain } = envelope
  const fall = (part: number) => sustain + (1 - sustain) * Math.exp(-5 * part)
  if (x < at.top) return x / at.top
  if (x < at.fallen) return fall((x - at.top) / (at.fallen - at.top))
  if (x <= at.held) return fall(1)
  if (x < at.end) return fall(1) * (1 - (x - at.held) / (at.end - at.held)) ** 2
  return 0
}

function cornerSpots({ props, cols, rows }: View) {
  const at = layout(props.envelope, cols)
  const row = (level: number) => Math.round((1 - level) * (rows - 1))
  return [[at.top, 0], [at.fallen, row(props.envelope.sustain)], [at.end, rows - 1]].map(([x = 0, y = 0]) => ({ x: Math.round(x), y }))
}

function drag(c: View, corner: Corner, x: number, y: number) {
  const at = layout(c.props.envelope, c.cols)
  const time = (key: keyof typeof TIMES, from: number) =>
    fromSlider(TIMES[key], Math.max(0, Math.min(1, (x - from) / at.room)))
  if (corner === 0) c.props.onChange({ attack: time('attack', 0) })
  else if (corner === 1) c.props.onChange({ decay: time('decay', at.top), sustain: Math.max(0, Math.min(1, 1 - y / (c.rows - 1))) })
  else c.props.onChange({ release: time('release', at.held) })
}

function paint(c: View, painter: CellPainter) {
  const { style, cols, rows } = c
  const at = layout(c.props.envelope, cols)
  painter.fill(0, rows - 1, cols, 1, '·', { fg: style.base })
  for (let x = 0; x < cols; x++) {
    // Two steps to a row, as half blocks.
    const halves = Math.round(levelAt(c.props.envelope, at, x) * rows * 2)
    for (let n = 0; n < Math.floor(halves / 2); n++) painter.put(x, rows - 1 - n, '█', { fg: style.fill })
    if (halves % 2) painter.put(x, rows - 1 - Math.floor(halves / 2), '▄', { fg: style.fill })
  }
  cornerSpots(c).forEach(({ x, y }, i) => {
    const active = i === c.state.corner && (c.focused || c.pressed)
    painter.put(x, y, '■', { fg: active ? style.active : style.corner })
  })
}

const envelopeShape = defineControl<EnvelopeShapeProps, EnvelopeState, EnvelopeStyle>({
  name: 'envelopeShape',
  init: () => ({ corner: 1 }),
  style: ({ colors }) => ({ fill: colors.good, corner: colors.accent, active: colors.textStrong, base: colors.border }),
  focusable: () => true,
  paint,

  onPointer(c, event) {
    if (event.type === 'down') {
      if (event.button !== 0) return false
      // The nearest corner. A row counts for two columns, as it is about twice as high as a column is wide.
      const far = cornerSpots(c).map(({ x, y }) => Math.hypot(x - event.x, (y - event.y) * 2))
      const corner = CORNERS.reduce((best, one) => (far[one]! < far[best]! ? one : best))
      c.setState({ corner })
      if (far[corner]! > 1) drag(c, corner, event.x, event.y)
      return true
    }
    if (event.type === 'move' && c.pressed) {
      drag(c, c.state.corner, event.x, event.y)
      return true
    }
    if (event.type === 'up' || event.type === 'cancel') c.props.onRelease()
    return false
  },

  onKey(c, event) {
    if (event.ctrl || event.alt || event.meta) return false
    const { corner } = c.state
    const { envelope } = c.props
    const sideways = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    const upright = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0
    if (event.key === ' ' || event.key === 'Enter') {
      c.setState({ corner: ((corner + 1) % 3) as Corner })
      return true
    }
    if (sideways) {
      const key = (['attack', 'decay', 'release'] as const)[corner]
      const next = toSlider(TIMES[key], envelope[key]) + sideways * KEY_STEP
      c.props.onChange({ [key]: fromSlider(TIMES[key], Math.max(0, Math.min(1, next))) })
    } else if (upright && corner === 1) c.props.onChange({ sustain: Math.max(0, Math.min(1, envelope.sustain + upright * 0.05)) })
    else return false
    c.props.onRelease()
    return true
  },
})

export const EnvelopeShape = controlComponent(envelopeShape)
