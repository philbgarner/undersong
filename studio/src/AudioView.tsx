// A recording to cut loops out of: its wave, and below that how high its sounds are. Real graphics, with the beats of the timeline around it.
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { BeatRange } from '../../src/index.ts'
import { spectrogram } from '../../src/synth/index.ts'
import { METAL, useAccent } from './hardware.tsx'
import { Overlay } from './Overlay.tsx'
import { outline } from './ToneDialog.tsx'
import { playedBeats } from './useBench.ts'
import type { Span } from './useSpan.ts'

/** The size of a cell, on which the drawing is based. */
const CELL = { width: 9, height: 16 }
/** What can be told apart by eye, in hertz. */
const HERTZ = { lowest: 40, highest: 16_000 }
const MARKS = [100, 1000, 10_000]
/** From nothing to the brightest, in decibels. */
const LOUDNESS = { from: -80, to: -8 }
/** Columns of the spectrogram: finer ones would only look the same. */
const COLUMN = 3
/** The share of the wave in the height that the loops leave free. */
const WAVE = 0.36
const LANE = 16
const LANES_MAX = 3
/** A hand that shakes a little still clicks. */
const CLICK = 5
/** While the mouse is past the edge, it scrolls a bar every so many ms. */
const SCROLL_EVERY = 250

/** A loop in the recording, in beats. */
export interface Block extends BeatRange {
  id: string
  name: string
}

interface AudioViewProps {
  samples: Float32Array
  sampleRate: number
  /** Where beat 0 is, and how long a beat is, in seconds. */
  first: number
  beat: number
  beatsPerBar: number
  span: Span
  /** Columns before the first beat shown, and of each beat. */
  left: number
  cell: number
  rows: number
  blocks: readonly Block[]
  picked: string | null
  caret: number
  range: BeatRange | null
  playing: boolean
  snap(range: BeatRange): BeatRange
  onSeek(beat: number): void
  onRange(range: BeatRange): void
  onPick(id: string): void
}

/** Loops that lie over each other get a row each, as far as there are any. */
function lanesOf(blocks: readonly Block[]): { block: Block; lane: number }[] {
  const ends: number[] = []
  return blocks.map((block) => {
    const free = ends.findIndex((end) => end <= block.from + 1e-3)
    const lane = free >= 0 ? free : Math.min(LANES_MAX - 1, ends.length)
    ends[lane] = Math.max(block.to, ends[lane] ?? 0)
    return { block, lane }
  })
}

const share = (hertz: number) => Math.log(hertz / HERTZ.lowest) / Math.log(HERTZ.highest / HERTZ.lowest)

export function AudioView(props: AudioViewProps) {
  const { samples, sampleRate, first, beat, beatsPerBar, span, left, cell, rows, blocks, picked, caret, playing } = props
  const { from, to } = span
  const accent = useAccent()
  const svg = useRef<SVGSVGElement>(null)
  const head = useRef<SVGLineElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [drag, setDrag] = useState<{ id: number; from: number; to: number; x: number; moved: boolean } | null>(null)
  const scrolled = useRef(0)

  const beatWidth = cell * CELL.width
  const size = { left: left * CELL.width, width: (to - from) * beatWidth, height: rows * CELL.height }
  const lanes = lanesOf(blocks)
  const laneCount = Math.max(1, ...lanes.map(({ lane }) => lane + 1))
  const loopsTop = size.height - laneCount * LANE
  const waveHeight = Math.round(loopsTop * WAVE)
  const highs = { top: waveHeight, height: loopsTop - waveHeight }
  const xOf = (at: number) => size.left + (at - from) * beatWidth
  const [start, end] = [first + from * beat, first + to * beat]

  const wave = useMemo(() => {
    const part = new Float32Array(Math.max(1, Math.round((end - start) * sampleRate)))
    part.set(samples.subarray(Math.round(start * sampleRate), Math.round(start * sampleRate) + part.length))
    return outline(part, size.width)
  }, [samples, sampleRate, start, end, size.width])
  /** The same for every part of it, so that a quiet one looks quiet. */
  const loudest = useMemo(() => samples.reduce((most, value) => Math.max(most, Math.abs(value)), 1e-4), [samples])
  const wavePath = useMemo(() => {
    const [middle, half] = [waveHeight / 2, waveHeight / 2 - 3]
    return wave.map(([low, high], x) => `M${size.left + x + 0.5} ${(middle - (high / loudest) * half - 0.4).toFixed(1)}V${(middle - (low / loudest) * half + 0.4).toFixed(1)}`).join('')
  }, [wave, loudest, waveHeight, size.left])

  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context || highs.height <= 0) return
    const [columns, lines] = [Math.ceil(size.width / COLUMN), Math.ceil(highs.height / 2)]
    const picture = spectrogram(samples, sampleRate, { from: start, to: end, columns, rows: lines, ...HERTZ })
    context.canvas.width = columns
    context.canvas.height = lines
    const image = context.createImageData(columns, lines)
    const colours = [[10, 10, 11], (accent.match(/\d+/g) ?? []).map(Number), [255, 255, 255]]
    for (let column = 0; column < columns; column++) {
      for (let row = 0; row < lines; row++) {
        // High sounds are quieter in all music, so they are lifted a little.
        const db = (picture[column * lines + row] as number) + (row / lines) * 12
        const at = Math.max(0, Math.min(1, (db - LOUDNESS.from) / (LOUDNESS.to - LOUDNESS.from))) ** 1.6 * 2
        const [one, other] = at < 1 ? [colours[0], colours[1]] : [colours[1], colours[2]]
        const mix = at < 1 ? at : (at - 1) * 0.8
        const pixel = ((lines - 1 - row) * columns + column) * 4
        for (let part = 0; part < 3; part++) image.data[pixel + part] = (one?.[part] ?? 0) * (1 - mix) + (other?.[part] ?? 0) * mix
        image.data[pixel + 3] = 255
      }
    }
    context.putImageData(image, 0, 0)
  }, [samples, sampleRate, start, end, size.width, highs.height, accent])

  useEffect(() => {
    if (!playing) return
    let frame = 0
    const look = () => {
      const at = playedBeats(beatsPerBar)
      const isShown = at !== null && at >= from && at < to
      head.current?.setAttribute('visibility', isShown ? 'visible' : 'hidden')
      if (isShown) head.current?.setAttribute('transform', `translate(${size.left + (at - from) * beatWidth})`)
      frame = requestAnimationFrame(look)
    }
    look()
    return () => cancelAnimationFrame(frame)
  }, [playing, beatsPerBar, from, to, size.left, beatWidth])

  const wheeled = useEffectEvent((event: WheelEvent) => {
    const by = Math.sign(event.deltaX || event.deltaY)
    if (event.ctrlKey || !by || (!span.canBack && !span.canForward)) return
    event.preventDefault()
    span.scrollTo(from + by * beatsPerBar)
  })
  useEffect(() => {
    const element = svg.current
    // React's own listener couldn't keep the page from scrolling.
    const listen = (event: WheelEvent) => wheeled(event)
    element?.addEventListener('wheel', listen, { passive: false })
    return () => element?.removeEventListener('wheel', listen)
  }, [])

  /** In units of the drawing, from its left. */
  const placeOf = (event: React.PointerEvent) => {
    const box = svg.current?.getBoundingClientRect()
    return box ? ((event.clientX - box.left) / box.width) * (size.left + size.width) : 0
  }
  const beatAt = (x: number) => Math.max(from, Math.min(to - 1, from + Math.floor((x - size.left) / beatWidth)))
  const rangeOf = (one: { from: number; to: number }) => props.snap({ from: Math.min(one.from, one.to), to: Math.max(one.from, one.to) + 1 })

  const press = (event: React.PointerEvent<SVGSVGElement>) => {
    const x = placeOf(event)
    if (event.button !== 0 || x < size.left) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({ id: event.pointerId, from: beatAt(x), to: beatAt(x), x, moved: false })
  }
  const move = (event: React.PointerEvent) => {
    if (drag?.id !== event.pointerId) return
    const x = placeOf(event)
    const moved = drag.moved || Math.abs(x - drag.x) > CLICK
    if (moved) setDrag({ ...drag, to: beatAt(x), moved })
    const past = x < size.left ? -1 : x > size.left + size.width ? 1 : 0
    if (!past || event.timeStamp - scrolled.current < SCROLL_EVERY) return
    scrolled.current = event.timeStamp
    span.scrollTo(from + past * beatsPerBar)
  }
  const release = (event: React.PointerEvent) => {
    if (drag?.id !== event.pointerId) return
    setDrag(null)
    if (event.type === 'pointercancel') return
    if (drag.moved) return props.onRange(rangeOf(drag))
    const box = svg.current?.getBoundingClientRect()
    const y = box ? ((event.clientY - box.top) / box.height) * size.height : 0
    const at = from + (drag.x - size.left) / beatWidth
    // The one on top, where several lie over each other.
    const hit = y >= loopsTop && [...lanes].reverse().find(({ block, lane }) => lane === Math.floor((y - loopsTop) / LANE) && at >= block.from && at < block.to)
    if (hit) props.onPick(hit.block.id)
    else props.onSeek(drag.from)
  }

  const range = drag?.moved ? rangeOf(drag) : props.range
  const beats = Array.from({ length: to - from }, (_, i) => from + i)
  const inside = (at: number) => Math.max(size.left, Math.min(size.left + size.width, xOf(at)))
  return (
    <Overlay width={left + (to - from) * cell} height={rows} style={{ background: METAL.plate }}>
      <canvas
        ref={canvas} aria-hidden
        style={{ position: 'absolute', left: `${(size.left / (size.left + size.width)) * 100}%`, width: `${(size.width / (size.left + size.width)) * 100}%`, top: `${(highs.top / size.height) * 100}%`, height: `${(highs.height / size.height) * 100}%` }}
      />
      <svg
        ref={svg} role="group" aria-label="The recording: its wave and its frequencies" viewBox={`0 0 ${size.left + size.width} ${size.height}`} preserveAspectRatio="none" width="100%" height="100%"
        fontFamily="system-ui, sans-serif" fontSize={11} style={{ position: 'absolute', inset: 0, cursor: 'crosshair' }}
        onPointerDown={press} onPointerMove={move} onPointerUp={release} onPointerCancel={release}
      >
        <rect width={size.left + size.width} height={size.height} fill="transparent" />
        <rect x={size.left} width={size.width} height={waveHeight} fill={METAL.slot} />
        <rect x={size.left} y={loopsTop} width={size.width} height={size.height - loopsTop} fill={METAL.slot} />
        <path d={wavePath} stroke={accent} strokeWidth={1} />
        {beats.map((at) => {
          const isBar = at % beatsPerBar === 0
          return <line key={at} x1={xOf(at)} x2={xOf(at)} y2={size.height} stroke={METAL.ink} strokeWidth={isBar ? 1.4 : 0.8} strokeDasharray={isBar ? undefined : '3 4'} opacity={isBar ? 0.75 : 0.35} />
        })}
        <g fill={METAL.ink} textAnchor="end">
          <text x={size.left - 8} y={waveHeight / 2 + 4}>Wave</text>
          {MARKS.map((hertz) => {
            const y = highs.top + highs.height * (1 - share(hertz))
            return (
              <g key={hertz}>
                <text x={size.left - 8} y={y + 4}>{hertz >= 1000 ? `${hertz / 1000} kHz` : `${hertz} Hz`}</text>
                <line x1={size.left - 5} x2={size.left} y1={y} y2={y} stroke={METAL.dim} />
              </g>
            )
          })}
          <text x={size.left - 8} y={loopsTop + 12}>Loops</text>
        </g>
        {lanes.filter(({ block }) => block.to > from && block.from < to).map(({ block, lane }) => {
          const [x, width] = [inside(block.from), inside(block.to) - inside(block.from)]
          const isPicked = block.id === picked
          return (
            <svg key={block.id} x={x + 1} y={loopsTop + lane * LANE + 1} width={Math.max(1, width - 2)} height={LANE - 2} style={{ cursor: 'pointer' }}>
              <title>{block.name}</title>
              <rect width="100%" height="100%" rx={3} fill={isPicked ? accent : METAL.edge} />
              <text x={5} y={11} fill={isPicked ? '#000' : METAL.ink}>{block.name}</text>
            </svg>
          )
        })}
        {range && range.to > from && range.from < to && (
          <rect x={inside(range.from)} width={inside(range.to) - inside(range.from)} height={loopsTop} fill={METAL.ink} fillOpacity={0.2} stroke={METAL.ink} strokeWidth={1.5} pointerEvents="none" />
        )}
        {!playing && !range && caret >= from && caret < to && <line x1={xOf(caret)} x2={xOf(caret)} y2={loopsTop} stroke="#fff" strokeWidth={2} />}
        {playing && <line ref={head} y2={loopsTop} stroke="#fff" strokeWidth={2} visibility="hidden" />}
      </svg>
    </Overlay>
  )
}
