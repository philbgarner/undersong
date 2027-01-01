// The scrollbar under a timeline that is longer than the screen is wide. That of atomic-tui only goes up and down.
import { defineControl, maxOffset, scrollbarDrag, scrollbarGrab, scrollbarStyle, scrollbarTarget, thumbOf, type ControlView, type ScrollbarStyle, type ScrollMetrics } from 'atomic-tui'
import { controlComponent } from 'atomic-tui/react'

interface ScrollbarProps {
  /** How many steps there are, and which of them are shown. */
  total: number
  from: number
  to: number
  /** It moves by so many steps, such as those of a bar. */
  snap: number
  width: number
  onScroll(step: number): void
}
interface ScrollbarState {
  /** How far into the thumb the mouse holds it. */
  grab: number | null
}
type View = ControlView<ScrollbarProps, ScrollbarState, ScrollbarStyle>

const metricsOf = ({ total, from, to, snap }: ScrollbarProps): ScrollMetrics => ({ total: total / snap, view: (to - from) / snap, offset: from / snap })

function scroll({ props }: View, offset: number) {
  const next = Math.max(0, Math.min(maxOffset(metricsOf(props)), offset)) * props.snap
  if (next !== props.from) props.onScroll(next)
}

export const HorizontalScrollbar = controlComponent(defineControl<ScrollbarProps, ScrollbarState, ScrollbarStyle>({
  name: 'horizontalScrollbar',
  init: () => ({ grab: null }),
  style: scrollbarStyle,
  measure: ({ props }) => ({ cols: props.width, rows: 1 }),
  paint(c, painter) {
    const { style } = c
    const { total, view, offset } = metricsOf(c.props)
    const track = c.cols - 2
    const thumb = thumbOf(total, view, offset, track)
    painter.put(0, 0, '◄', { fg: style.arrow })
    painter.fill(1, 0, track, 1, style.trackGlyph, { fg: style.track })
    painter.fill(1 + thumb.start, 0, thumb.size, 1, style.thumbGlyph, { fg: c.hovered || c.state.grab !== null ? c.theme.colors.accent : style.thumb })
    painter.put(c.cols - 1, 0, '►', { fg: style.arrow })
  },
  onPointer(c, event) {
    const metrics = metricsOf(c.props)
    if (event.type === 'down' && event.button === 0) {
      const grab = scrollbarGrab(event.x, c.cols, metrics)
      c.setState({ grab })
      if (grab === null) scroll(c, scrollbarTarget(event.x, c.cols, metrics))
      return true
    }
    if (c.state.grab === null) return false
    if (event.type === 'move') scroll(c, scrollbarDrag(event.x, c.cols, metrics, c.state.grab))
    else if (event.type === 'up' || event.type === 'cancel') c.setState({ grab: null })
    else return false
    return true
  },
  onWheel(c, event) {
    const by = event.cols || event.rows
    if (!by) return false
    scroll(c, metricsOf(c.props).offset + Math.sign(by))
    return true
  },
}))
