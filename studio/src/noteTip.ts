// The box that says what a note is. Like the tooltips of atomic-tui, which describe a whole control and not a part of one.
import { createNode, defineControl, LAYER_ORDER, placePopup, type Color, type UiNode } from 'atomic-tui'

interface Area {
  x: number
  y: number
  cols: number
  rows: number
}

export interface NoteTipProps {
  lines: readonly string[]
  /** The cells of the note on the screen. Null while they can't be seen. */
  anchor(): Area | null
}
interface NoteTipStyle {
  title: Color
  text: Color
  background: Color
  border: Color
}

const noteTip = defineControl<NoteTipProps, undefined, NoteTipStyle>({
  name: 'noteTip',
  layer: LAYER_ORDER.tooltip,
  defaults: { passThrough: true },
  style: ({ colors }) => ({ title: colors.textStrong, text: colors.text, background: colors.surfaceRaised, border: colors.border }),
  measure: ({ props: { lines } }) => ({ cols: Math.max(0, ...lines.map((line) => line.length)) + 4, rows: lines.length + 2 }),
  placeFloat(c, size, screen) {
    const area = c.props.anchor()
    return area ? placePopup(area, size, screen, { side: 'above' }) : { x: 0, y: 0, cols: 0, rows: 0 }
  },
  paint(c, painter) {
    const { title, text, background: bg, border } = c.style
    painter.box(0, 0, c.cols, c.rows, { border: 'single', fg: border, bg, fill: ' ' })
    c.props.lines.forEach((line, i) => painter.text(2, 1 + i, line, { fg: i === 0 ? title : text, bg }))
  },
})

export const createNoteTip = (props: NoteTipProps): UiNode => createNode(noteTip, { ...props, passThrough: true })
