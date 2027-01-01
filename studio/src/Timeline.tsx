// The panel around a grid of steps. Its top edge is a ruler: a click there sets where the music plays from, and dragging
// chooses a part to repeat. Both are shown in a layer of their own, over everything in the panel.
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { defineControl, withAlpha, type Color, type ControlView } from 'atomic-tui'
import { Column, controlComponent, Label, Row, Stack } from 'atomic-tui/react'
import type { BeatRange } from '../../src/index.ts'
import { Panel } from './frames.ts'
import { HorizontalScrollbar } from './Scrollbar.ts'
import { oppositeOf, vignetteOf } from './shades.ts'
import { playedBeats } from './useBench.ts'
import type { Span } from './useSpan.ts'

const SHADE = 0.3

export const TIMELINE_HINT = 'Top edge: click to play from there, drag to mark a part that repeats.'
/** The rows of its scrollbar. */
export const SCROLL_ROWS = 1

/** The columns that show steps, on one page of the grid. */
interface Ruler {
  /** The columns in the panel before the first step. */
  left: number
  /** The steps shown, from `from` up to but not including `to`. */
  from: number
  to: number
  /** The columns of one step. */
  cell: number
}

interface MarksProps extends Ruler {
  /** The column that plays, counted from the first step. Null when it is on another page. */
  caret: number | null
  /** The steps that repeat, up to but not including `to`. */
  range: { from: number; to: number } | null
  onPick(step: number): void
  onRange(from: number, to: number): void
  /** What is marked when the mouse went over these steps. Left out: just those. */
  snap?: ((range: { from: number; to: number }) => { from: number; to: number }) | undefined
  /** The mouse button went down on the ruler, or came up again. */
  onHold(held: boolean): void
}
interface MarksState {
  /** The columns where the mouse went down and where it is now. */
  drag: { from: number; to: number } | null
}
interface MarksStyle {
  mark: Color
  shade: Color
  behind: Color
}
type Marks = ControlView<MarksProps, MarksState, MarksStyle>

/** The steps the mouse has gone over, or null for no more than a click. */
function dragged({ props: { from, cell, snap }, state: { drag } }: Marks): { from: number; to: number } | null {
  if (!drag) return null
  const [first, last] = [Math.min(drag.from, drag.to), Math.max(drag.from, drag.to)]
  // A hand that shakes a little still clicks.
  if (last - first < Math.min(2, cell)) return null
  const range = { from: from + Math.floor(first / cell), to: from + Math.floor(last / cell) + 1 }
  return snap ? snap(range) : range
}

const marks = defineControl<MarksProps, MarksState, MarksStyle>({
  name: 'timelineMarks',
  covers: false,
  defaults: { layer: true, width: 'fill', height: 'fill' },
  init: () => ({ drag: null }),
  style: ({ colors }) => {
    const mark = oppositeOf(colors.surface)
    return { mark, shade: withAlpha(mark, SHADE), behind: vignetteOf(colors.surface, colors.surfaceRaised).corner }
  },

  paint(c, painter) {
    const { left, from, to, cell, caret } = c.props
    const { mark, shade, behind } = c.style
    const range = dragged(c) ?? c.props.range
    const width = (to - from) * cell
    const x = left + 1
    // A layer isn't cut off where the panel is, when that has been scrolled away.
    const seen = c.node.parent?.clip ?? c.node.clip
    const { rect } = c.node
    const isSeen = (row: number) => rect.y + row >= seen.y && rect.y + row < seen.y + seen.rows
    const first = range ? (range.from - from) * cell : 0
    const last = range ? (range.to - from) * cell - 1 : -1

    // The ruler takes the mouse. Everything below it goes through to the panel.
    if (isSeen(0)) {
      painter.fill(x, 0, width, 1, ' ')
      for (let col = Math.max(0, first); col <= Math.min(width - 1, last); col++) {
        painter.put(x + col, 0, col === first ? '►' : col === last ? '◄' : '═', { fg: mark, bg: behind })
      }
      // The ends of a range stay in sight.
      const isEnd = range !== null && (caret === first || caret === last)
      if (caret !== null && !isEnd) painter.put(x + caret, 0, '▼', { fg: mark, bg: behind })
    }
    for (let row = 1; row < c.rows - 1; row++) {
      if (!isSeen(row)) continue
      const shaded = { bg: shade, passThrough: true }
      if (range) {
        for (let col = Math.max(0, first); col <= Math.min(width - 1, last); col++) if (col !== caret) painter.put(x + col, row, ' ', shaded)
      } else if (caret !== null) painter.put(x + caret, row, ' ', shaded)
    }
    if (caret !== null && isSeen(c.rows - 1)) painter.put(x + caret, c.rows - 1, '▲', { fg: mark, bg: behind, passThrough: true })
  },

  onPointer(c, event) {
    const { left, from, to, cell } = c.props
    const col = Math.max(0, Math.min((to - from) * cell - 1, event.x - left - 1))
    const { drag } = c.state
    if (event.type === 'down') {
      if (event.button !== 0 || event.y !== 0) return false
      c.setState({ drag: { from: col, to: col } })
      c.props.onHold(true)
      return true
    }
    if (!drag) return false
    if (event.type === 'move') c.setState({ drag: { ...drag, to: col } })
    else if (event.type === 'cancel') {
      c.setState({ drag: null })
      c.props.onHold(false)
    } else if (event.type === 'up') {
      c.props.onHold(false)
      const range = dragged(c)
      c.setState({ drag: null })
      if (range) c.props.onRange(range.from, range.to)
      else c.props.onPick(from + Math.floor(drag.from / cell))
    } else return false
    return true
  },
})
const TimelineMarks = controlComponent(marks)

interface TimelineProps extends Pick<Ruler, 'left' | 'cell'>, Pick<MarksProps, 'snap'> {
  title: string
  /** The part that is shown. Where that isn't all of it, there is a scrollbar. */
  span: Span
  beatsPerBar: number
  /** Below 1 when a step is longer than a beat. */
  stepsPerBeat: number
  playing: boolean
  /** Where it plays from, in beats. */
  caret: number
  range: BeatRange | null
  onSeek(beat: number): void
  onRange(range: BeatRange): void
  /** Whether something is being dragged in the grid, so that it has to stay where it is. */
  isHeld(): boolean
  children: ReactNode
}

export function Timeline({ title, beatsPerBar, stepsPerBeat, playing, caret, range, onSeek, onRange, isHeld, children, left, cell, span, snap }: TimelineProps) {
  const { from, to } = span
  const { total } = span.bar
  const [played, setPlayed] = useState<number | null>(null)
  const columnOf = (beats: number) => {
    const step = (beats * stepsPerBeat) % total
    // A caret on a step is in its first column, also after rounding.
    return step >= from && step < to ? Math.floor((step - from) * cell + 1e-6) : null
  }
  const isRulerHeld = useRef(false)
  const wasPlaying = useRef(false)
  const turnTo = useEffectEvent((step: number) => {
    if (!isRulerHeld.current && !isHeld()) span.show(step)
  })
  useEffect(() => {
    if (!playing) {
      wasPlaying.current = false
      return
    }
    // Who turns to another page while it plays wants to see that one. The grid goes along again once the playhead gets there.
    let isFollowing = !wasPlaying.current
    wasPlaying.current = true
    let frame = 0
    const look = () => {
      const beats = playedBeats(beatsPerBar)
      const step = beats === null ? null : (beats * stepsPerBeat) % total
      const isShown = step !== null && step >= from && step < to
      setPlayed(isShown ? Math.floor((step - from) * cell + 1e-6) : null)
      if (isShown) isFollowing = true
      else if (step !== null && isFollowing) turnTo(step)
      frame = requestAnimationFrame(look)
    }
    look()
    return () => cancelAnimationFrame(frame)
  }, [playing, beatsPerBar, stepsPerBeat, total, from, to, cell])

  const timeline = (
    <Stack width="fill">
      <Panel title={title} width="fill">{children}</Panel>
      <TimelineMarks
        left={left} from={from} to={to} cell={cell} snap={snap} caret={playing ? played : columnOf(caret)}
        range={range && { from: Math.round(range.from * stepsPerBeat), to: Math.round(range.to * stepsPerBeat) }}
        onHold={(held) => (isRulerHeld.current = held)}
        onPick={(step) => onSeek(step / stepsPerBeat)}
        onRange={(first, last) => onRange({ from: first / stepsPerBeat, to: last / stepsPerBeat })}
      />
    </Stack>
  )
  if (!span.canBack && !span.canForward) return timeline
  return (
    <Column width="fill" align="stretch">
      {timeline}
      <Row>
        <Label width={left + 1}> </Label>
        <HorizontalScrollbar {...span.bar} width={(to - from) * cell} onScroll={span.scrollTo} />
      </Row>
    </Column>
  )
}

/** What belongs to a timeline but would be in the way inside it. In line with what is in the frame. */
export function Below({ children }: { children: ReactNode }) {
  return (
    <Row>
      <Label width={1}> </Label>
      <Column>{children}</Column>
    </Row>
  )
}
