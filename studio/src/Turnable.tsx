// Knobs and faders. They are real graphics, so the mouse sets them more finely than cells would allow.
import { createContext, use, useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import type { UiKeyEvent, UiNode } from 'atomic-tui'
import { Column, Label, Row, useInput } from 'atomic-tui/react'
import { LABEL_STYLE, METAL, OFF_STYLE, useAccent } from './hardware.tsx'
import { SlotMeter } from './Meter.tsx'
import { Overlay } from './Overlay.tsx'
import { angleAt, FINE, hasMiddle, notchSteps, placeOf, stepped, travelOf, valueAfter, type Turn } from './turning.ts'
import { ValueField } from './ValueField.tsx'

/** Called before a control is moved again, so that each time can be undone by itself. */
export const BeforeTurn = createContext<(() => void) | null>(null)

export interface TurnableProps extends Turn {
  value: number
  /** Its whole name, such as "Filter Env Amt". */
  name: string
  format(value: number): string
  /** What a double click goes back to. */
  start?: number | undefined
  onChange(value: number): void
  /** It has come to rest at a new value. */
  onDone?: (() => void) | undefined
}

/** How far the mouse goes for all of a knob's range, in pixels. */
const KNOB_WAY = 180
/** How long the wheel and the keys are still before it counts as done, in ms. */
const REST = 300
/** The size of a cell, on which the drawings are based. */
const CELL = { width: 9, height: 16 }

/** Where a fader's cap can be, from its low to its high end, along `size` units. */
interface Way {
  isUpright: boolean
  size: number
  /** From the ends of the drawing to the middle of the cap there. */
  margin: number
  /** Half of the cap. */
  cap: number
}

interface TurnableViewProps extends TurnableProps {
  width: number
  height: number
  /** Null for a knob. */
  way: Way | null
  /** Whether the wheel moves it. Where a list is scrolled it would do so by accident. */
  hasWheel: boolean
  isOff?: boolean
  children(state: { place: number; hasKeys: boolean }): ReactNode
  viewBox: string
}

function TurnableView({ width, height, way, hasWheel, isOff = false, viewBox, children, name, format, start, onChange, onDone, value, ...turn }: TurnableViewProps) {
  const input = useInput()
  const beforeTurn = use(BeforeTurn)
  const node = useRef<UiNode>(null)
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<{ id: number; travel: number; at: number; value: number; from: number } | null>(null)
  const resting = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [hasKeys, setHasKeys] = useState(false)

  const latestDone = useRef(onDone)
  useEffect(() => void (latestDone.current = onDone))
  /** Tells that it is done a moment later, when what it set is known everywhere. */
  const rest = (ms: number) => {
    clearTimeout(resting.current)
    resting.current = setTimeout(() => {
      resting.current = undefined
      latestDone.current?.()
    }, ms)
  }
  useEffect(() => () => clearTimeout(resting.current), [])
  /** For the wheel and the keys, where many small changes are one. */
  const nudge = (next: number) => {
    if (next === value) return
    if (resting.current === undefined) beforeTurn?.()
    onChange(next)
    rest(REST)
  }

  const onKey = ({ key, shift, ctrl, alt, meta }: UiKeyEvent): boolean => {
    if (ctrl || alt || meta) return false
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[key]
    if (by !== undefined) nudge(stepped(turn, value, by, shift))
    else if (key === 'Home') nudge(turn.min)
    else if (key === 'End') nudge(turn.max)
    else return false
    return true
  }

  const wheeled = useEffectEvent((event: WheelEvent) => {
    if (event.ctrlKey || event.deltaY + event.deltaX === 0) return
    event.preventDefault()
    // With Shift, some browsers turn it sideways.
    const up = event.deltaY + event.deltaX < 0 ? 1 : -1
    nudge(stepped(turn, value, up * notchSteps(turn), event.shiftKey))
  })
  useEffect(() => {
    const element = svg.current
    if (!element || !hasWheel) return
    // React's own listener couldn't keep the page from scrolling.
    const listen = (event: WheelEvent) => wheeled(event)
    element.addEventListener('wheel', listen, { passive: false })
    return () => element.removeEventListener('wheel', listen)
  }, [hasWheel])

  /** A press elsewhere leaves the arrow keys to that. */
  useEffect(() => {
    if (!hasKeys) return
    const leave = (event: PointerEvent) => {
      if (!svg.current?.contains(event.target as Node) && input.focused === node.current) input.focus(null)
    }
    window.addEventListener('pointerdown', leave, true)
    return () => window.removeEventListener('pointerdown', leave, true)
  }, [hasKeys, input])

  /** Pixels of the screen for one unit of the drawing. */
  const scale = () => {
    const box = svg.current?.getBoundingClientRect()
    return box && way ? (way.isUpright ? box.height : box.width) / way.size : 1
  }
  const press = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    input.focus(node.current)
    beforeTurn?.()
    const at = way && !way.isUpright ? event.clientX : -event.clientY
    drag.current = { id: event.pointerId, travel: travelOf(turn, value), at, value, from: value }
    if (!way) return
    const box = event.currentTarget.getBoundingClientRect()
    const from = (way.isUpright ? box.bottom - event.clientY : event.clientX - box.left) / scale()
    const long = way.size - 2 * way.margin
    // Beside the cap, it comes to the mouse.
    if (Math.abs(from - way.margin - placeOf(turn, value) * long) <= way.cap) return
    const travel = Math.min(1, Math.max(0, (from - way.margin) / long))
    drag.current.travel = travel
    move(travel, event.shiftKey)
  }
  const move = (travel: number, isFine: boolean) => {
    const next = valueAfter(turn, travel, isFine)
    if (!drag.current || next === drag.current.value) return
    drag.current.value = next
    onChange(next)
  }
  const drags = (event: React.PointerEvent) => {
    const now = drag.current
    if (now?.id !== event.pointerId) return
    const at = way && !way.isUpright ? event.clientX : -event.clientY
    const long = way ? (way.size - 2 * way.margin) * scale() : KNOB_WAY
    now.travel = Math.min(1, Math.max(0, now.travel + ((at - now.at) / long) * (event.shiftKey ? FINE : 1)))
    now.at = at
    move(now.travel, event.shiftKey)
  }
  const release = (event: React.PointerEvent) => {
    if (drag.current?.id !== event.pointerId) return
    if (drag.current.value !== drag.current.from) rest(0)
    drag.current = null
  }
  const reset = () => {
    if (start === undefined || start === value) return
    beforeTurn?.()
    onChange(start)
    rest(0)
  }
  const help = isOff ? `${name}: ${format(value)}` : `${name}: ${format(value)}. Drag it, with Shift for small steps.${start === undefined ? '' : ` Double click: back to ${format(start)}.`}`
  return (
    <Overlay ref={node} width={width} height={height} {...(isOff ? {} : { onKey, onFocused: setHasKeys })}>
      <svg
        ref={svg} role="slider" aria-label={name} aria-valuemin={turn.min} aria-valuemax={turn.max} aria-valuenow={value} aria-valuetext={format(value)}
        aria-orientation={way && !way.isUpright ? 'horizontal' : 'vertical'} viewBox={viewBox} width="100%" height="100%" style={{ display: 'block', cursor: way && !way.isUpright ? 'ew-resize' : 'ns-resize', ...(isOff ? OFF_LOOK : {}) }}
        onPointerDown={press} onPointerMove={drags} onPointerUp={release} onPointerCancel={release} onDoubleClick={reset}
      >
        <title>{help}</title>
        <rect x="-50%" y="-50%" width="200%" height="200%" fill="transparent" />
        {children({ place: placeOf(turn, value), hasKeys })}
      </svg>
    </Overlay>
  )
}

const OFF_LOOK = { opacity: 0.35, pointerEvents: 'none' } as const

const TICKS = Array.from({ length: 25 }, (_, i) => i / 24)

function KnobFace({ place, hasKeys, isTwoSided }: { place: number; hasKeys: boolean; isTwoSided: boolean }) {
  const accent = useAccent()
  return (
    <>
      {TICKS.map((at) => {
        const isZero = isTwoSided && at === 0.5
        return (
          <line
            key={at} y1={isZero ? -23.5 : -22.5} y2={-18.5} stroke={isZero ? accent : METAL.ink} strokeWidth={isZero ? 2.2 : 1.1}
            transform={`rotate(${angleAt(at)})`}
          />
        )
      })}
      <circle cy={1.5} r={16.5} fill="#000" opacity={0.5} />
      <circle r={16} fill="url(#metal-rim)" />
      <circle r={15} fill="none" stroke="#000" strokeWidth={2} strokeDasharray="1.4 1.74" opacity={0.6} />
      <circle r={12.5} fill="url(#metal-cap)" stroke="#0c0c0d" strokeWidth={0.6} />
      {hasKeys && <circle r={16.6} fill="none" stroke={accent} strokeWidth={1} />}
      <line y1={-15} y2={-4} stroke={accent} strokeWidth={2.4} strokeLinecap="round" transform={`rotate(${angleAt(place)})`} />
    </>
  )
}

/** The rows of a knob, and where there is room for bigger ones. */
export const KNOB_ROWS = { small: 3, big: 4 }
/** The columns of a knob or an upright fader, with its label and its value. */
export const DIAL_COLS = 8
/** The columns of so many next to each other. */
export const across = (count: number) => count * (DIAL_COLS + 1) - 1

interface DialProps extends TurnableProps {
  /** What is written under it. */
  label: string
  /** Of the knob or the fader alone. */
  rows: number
  /** It shows its value, but can't be moved now. */
  isOff?: boolean
}

function Dial({ label, value, format, onChange, onDone, rows, isOff = false, children, ...turn }: DialProps & { children: ReactNode }) {
  const beforeTurn = use(BeforeTurn)
  return (
    <Column height={rows + 2}>
      {children}
      <Label width={DIAL_COLS} align="center" style={LABEL_STYLE}>{label}</Label>
      {isOff ? <Label width={DIAL_COLS} align="center" style={OFF_STYLE}>{format(value)}</Label> : <ValueField
        width={DIAL_COLS} value={value} min={turn.min} max={turn.max} format={format} onPlate
        onChange={(next) => {
          beforeTurn?.()
          onChange(next)
          onDone?.()
        }}
      />}
    </Column>
  )
}

export function Knob(props: DialProps) {
  return (
    <Dial {...props}>
      <TurnableView {...props} width={DIAL_COLS} height={props.rows} way={null} hasWheel viewBox="-24.5 -24.5 49 49">
        {(state) => <KnobFace {...state} isTwoSided={hasMiddle(props)} />}
      </TurnableView>
    </Dial>
  )
}

const MARKS = Array.from({ length: 11 }, (_, i) => i / 10)

/** A fader that goes up, as on a mixing desk. */
export function UprightFader(props: DialProps) {
  const accent = useAccent()
  const [width, size] = [DIAL_COLS * CELL.width, props.rows * CELL.height]
  const way: Way = { isUpright: true, size, margin: 10, cap: 8 }
  const middle = width / 2
  const y = (place: number) => size - way.margin - place * (size - 2 * way.margin)
  return (
    <Dial {...props}>
      <TurnableView {...props} width={DIAL_COLS} height={props.rows} way={way} hasWheel viewBox={`0 0 ${width} ${size}`}>
        {({ place, hasKeys }) => (
          <>
            {MARKS.map((at, i) => {
              const long = i % 5 === 0 ? 9 : 6
              return <path key={at} d={`M${middle - 11} ${y(at)}h${-long}M${middle + 11} ${y(at)}h${long}`} stroke={METAL.dim} strokeWidth={1} opacity={0.7} />
            })}
            <rect x={middle - 3} y={3} width={6} height={size - 6} rx={3} fill={METAL.slot} stroke="#333" strokeWidth={0.8} />
            <g transform={`translate(${middle - 17} ${y(place) - way.cap})`}>
              <rect y={2} width={34} height={17} rx={2.5} fill="#000" opacity={0.45} />
              <rect width={34} height={16} rx={2.5} fill="url(#metal-fader)" stroke={hasKeys ? accent : '#0c0c0d'} />
              <rect x={2} y={7} width={30} height={2} fill={accent} />
            </g>
          </>
        )}
      </TurnableView>
    </Dial>
  )
}

interface FaderProps extends TurnableProps {
  /** Of the fader alone. */
  width: number
  /** Of its value beside it. 0: it isn't shown. */
  valueWidth?: number
  /** Whether the value can be typed. */
  isTyped?: boolean
  /** Shows a level in its slot: the highest sample of each side a moment ago. */
  meter?: () => readonly number[]
  /** What can be typed, where that is more than the fader has. */
  typed?: { min: number; max: number }
}

/** A fader that lies flat, in one row. */
export function Fader({ width, valueWidth = 6, isTyped = true, typed, meter, ...props }: FaderProps) {
  const accent = useAccent()
  const beforeTurn = use(BeforeTurn)
  const size = width * CELL.width
  const way: Way = { isUpright: false, size, margin: 9, cap: 7 }
  return (
    <Row gap={1}>
      <TurnableView {...props} width={width} height={1} way={way} hasWheel={false} viewBox={`0 0 ${size} ${CELL.height}`}>
        {({ place, hasKeys }) => (
          <>
            <rect x={0.5} y={0.5} width={size - 1} height={CELL.height - 1} rx={3} fill={METAL.plate} stroke={METAL.edge} strokeWidth={0.8} />
            {meter ? <SlotMeter x={6} y={4.5} width={size - 12} height={7} read={meter} /> : (
              <>
                <rect x={6} y={6.5} width={size - 12} height={3} rx={1.5} fill={METAL.slot} />
                <rect x={6} y={6.5} width={3 + place * (size - 2 * way.margin)} height={3} rx={1.5} fill={accent} opacity={0.55} />
              </>
            )}
            <g transform={`translate(${way.margin + place * (size - 2 * way.margin)} 1.5)`}>
              <rect x={-way.cap} width={way.cap * 2} height={13} rx={2} fill="url(#metal-fader)" stroke={hasKeys ? accent : '#000'} />
              <rect x={-1} y={1.5} width={2} height={10} fill={accent} />
            </g>
          </>
        )}
      </TurnableView>
      {valueWidth > 0 && (isTyped ? (
        <ValueField
          width={valueWidth} value={props.value} min={typed?.min ?? props.min} max={typed?.max ?? props.max} format={props.format}
          onChange={(next) => {
            beforeTurn?.()
            props.onChange(next)
            props.onDone?.()
          }}
        />
      ) : <Label width={valueWidth}>{props.format(props.value)}</Label>)}
    </Row>
  )
}
