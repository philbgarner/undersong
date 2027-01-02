// Level meters, as real graphics. They move by themselves, without the rest of the screen being drawn again.
import { useEffect, useEffectEvent, useRef } from 'react'
import { METAL } from './hardware.tsx'
import { nextLevel, SILENT, type Level } from './levels.ts'
import { Overlay } from './Overlay.tsx'

/** Everything that moves does so in one go, once per frame. */
const movers = new Set<(time: number) => void>()
let request = 0
function moveAll(time: number) {
  for (const one of movers) one(time / 1000)
  request = movers.size > 0 ? requestAnimationFrame(moveAll) : 0
}
/** Calls it in every frame, with the time in seconds. */
export function useFrames(run: (time: number) => void) {
  const latest = useEffectEvent(run)
  useEffect(() => {
    const one = (time: number) => latest(time)
    movers.add(one)
    if (!request) request = requestAnimationFrame(moveAll)
    return () => void movers.delete(one)
  }, [])
}

interface SlotMeterProps {
  x: number
  y: number
  width: number
  height: number
  /** The highest sample of each side a moment ago. */
  read(): readonly number[]
  sides?: 1 | 2
}

/** The bars of a meter, in a drawing. */
export function SlotMeter({ x, y, width, height, read, sides = 2 }: SlotMeterProps) {
  const covers = useRef<(SVGRectElement | null)[]>([])
  const marks = useRef<(SVGRectElement | null)[]>([])
  const light = useRef<SVGCircleElement>(null)
  const levels = useRef<Level[]>([])
  const long = width - height - 2
  const thick = (height - (sides - 1)) / sides
  useFrames((time) => {
    const peaks = read()
    let clipped = false
    for (let side = 0; side < sides; side++) {
      const peak = sides === 1 ? Math.max(0, ...peaks) : (peaks[side] ?? 0)
      const level = nextLevel(levels.current[side] ?? SILENT, peak, time)
      levels.current[side] = level
      clipped ||= level.clipped
      const at = level.place * long
      covers.current[side]?.setAttribute('x', (x + at).toFixed(1))
      covers.current[side]?.setAttribute('width', (long + 1 - at).toFixed(1))
      marks.current[side]?.setAttribute('x', (x + Math.max(0, level.held * long - 1.5)).toFixed(1))
      marks.current[side]?.setAttribute('opacity', level.held > 0 ? '1' : '0')
    }
    light.current?.setAttribute('fill', clipped ? '#ff3b30' : '#3a1512')
  })
  const seen = (event: React.PointerEvent) => {
    event.stopPropagation()
    levels.current = levels.current.map((level) => ({ ...level, clipped: false }))
  }
  return (
    <>
      <rect x={x - 1} y={y - 1} width={width + 2} height={height + 2} rx={1.5} fill={METAL.slot} />
      {Array.from({ length: sides }, (_, side) => {
        const top = y + side * (thick + 1)
        return (
          <g key={side}>
            <rect x={x} y={top} width={long} height={thick} fill="url(#meter-fill)" />
            <rect ref={(one) => void (covers.current[side] = one)} x={x} y={top - 0.5} width={long + 1} height={thick + 1} fill="#191c1a" />
            <rect ref={(one) => void (marks.current[side] = one)} y={top} width={1.5} height={thick} fill={METAL.ink} opacity={0} />
          </g>
        )
      })}
      <g onPointerDown={seen} style={{ cursor: 'pointer' }}>
        <title>Lights up when it was too loud. Click: put it out.</title>
        <circle ref={light} cx={x + width - height / 2} cy={y + height / 2} r={Math.min(3.5, height / 2)} fill="#3a1512" />
      </g>
    </>
  )
}

/** A meter by itself, in one row. */
export function LevelMeter({ width, name, read, sides = 2 }: { width: number; name: string; read(): readonly number[]; sides?: 1 | 2 }) {
  const size = width * 9
  return (
    <Overlay width={width} height={1}>
      <svg viewBox={`0 0 ${size} 16`} width="100%" height="100%" role="img" aria-label={name} style={{ display: 'block' }}>
        <rect x={0.5} y={2.5} width={size - 1} height={11} rx={2} fill={METAL.plate} stroke={METAL.edge} strokeWidth={0.8} />
        <SlotMeter x={4} y={5} width={size - 8} height={6} read={read} sides={sides} />
      </svg>
    </Overlay>
  )
}
