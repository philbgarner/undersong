// An oscilloscope: the wave of the sound as it is now.
import { useEffect, useRef, useState } from 'react'
import { Button, Dropdown, Label, Row } from 'atomic-tui/react'
import { METAL, useAccent } from './hardware.tsx'
import { useFrames } from './Meter.tsx'
import { context } from './output.ts'
import { Overlay } from './Overlay.tsx'
import { steadyStart } from './scope.ts'
import { Fader } from './Turnable.tsx'
import { useStored } from './useStored.ts'

/** What is looked at, in samples: a third of a second. */
const SAMPLES = 16384
const TIME = { min: 0.001, max: 0.15 }
const HEIGHT = { min: 0.5, max: 20 }
const span = (value: number) => `${(value * 1000).toFixed(value < 0.01 ? 1 : 0)} ms`
const FIRST = { time: 0.02, height: 1 }

interface ScopeProps {
  cols: number
  rows: number
  master: AudioNode
  /** The stem that is selected, if any. */
  stem: { name: string; node: AudioNode } | undefined
}

export function Scope({ cols, rows, master, stem }: ScopeProps) {
  const accent = useAccent()
  const [source, setSource] = useStored('scope', ['master', 'stem'], 'master')
  const [seconds, setSeconds] = useState(FIRST.time)
  const [height, setHeight] = useState(FIRST.height)
  const [isFrozen, setFrozen] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const ear = useRef<AnalyserNode | null>(null)
  const samples = useRef(new Float32Array(SAMPLES))
  const last = useRef<Float32Array | null>(null)
  const node = source === 'stem' && stem ? stem.node : master
  useEffect(() => {
    const analyser = context.createAnalyser()
    analyser.fftSize = SAMPLES * 2
    node.connect(analyser)
    ear.current = analyser
    last.current = null
    return () => {
      node.disconnect(analyser)
      ear.current = null
    }
  }, [node])

  useFrames(() => {
    const [screen, analyser] = [canvas.current, ear.current]
    const pen = screen?.getContext('2d')
    if (!screen || !analyser || !pen) return
    const box = screen.getBoundingClientRect()
    const [width, high] = [Math.round(box.width * devicePixelRatio), Math.round(box.height * devicePixelRatio)]
    if (width === 0 || high === 0) return
    if (screen.width !== width || screen.height !== high) Object.assign(screen, { width, height: high })
    // While it is frozen it can still be looked at from closer.
    if (!isFrozen) analyser.getFloatTimeDomainData(samples.current)
    const length = Math.min(SAMPLES, Math.max(8, Math.round(seconds * context.sampleRate)))
    const start = steadyStart(samples.current, length, last.current?.length === length ? last.current : null)
    const shown = samples.current.slice(start, start + length)
    last.current = shown
    pen.clearRect(0, 0, width, high)
    pen.strokeStyle = METAL.edge
    pen.lineWidth = 1
    pen.beginPath()
    for (let i = 1; i < 10; i++) {
      const x = Math.round((i * width) / 10) + 0.5
      pen.moveTo(x, 0)
      pen.lineTo(x, high)
    }
    for (let i = 1; i < 4; i++) {
      const y = Math.round((i * high) / 4) + 0.5
      pen.moveTo(0, y)
      pen.lineTo(width, y)
    }
    pen.globalAlpha = 0.45
    pen.stroke()
    pen.globalAlpha = 1
    const yOf = (value: number) => high / 2 - (value * height * high) / 2
    pen.strokeStyle = accent
    pen.lineWidth = 1.5 * devicePixelRatio
    pen.lineJoin = 'round'
    pen.beginPath()
    const perPixel = length / width
    if (perPixel <= 2) shown.forEach((value, i) => pen.lineTo((i * width) / (length - 1), yOf(value)))
    else {
      // Of many samples in one column, all that lies between the lowest and the highest.
      for (let x = 0; x < width; x++) {
        let [low, top] = [Infinity, -Infinity]
        for (let i = Math.floor(x * perPixel); i < Math.min(length, Math.ceil((x + 1) * perPixel)); i++) {
          low = Math.min(low, shown[i] as number)
          top = Math.max(top, shown[i] as number)
        }
        pen.lineTo(x, yOf(top))
        pen.lineTo(x, yOf(low))
      }
    }
    pen.stroke()
  })

  const wide = cols >= 50
  const fader = Math.max(6, Math.floor((cols - 30) / 2))
  return (
    <>
      <Overlay width="fill" height={Math.max(2, rows - 2)} style={{ background: METAL.slot }}>
        <canvas ref={canvas} role="img" aria-label="The wave of the sound" style={{ display: 'block', width: '100%', height: '100%' }} />
      </Overlay>
      <Row gap={1}>
        <Label width={6}>Time</Label>
        <Fader name="Scope time" width={fader} valueWidth={7} isTyped={false} byRatio {...TIME} step={0.01} value={seconds} format={span} start={FIRST.time} onChange={setSeconds} />
        {wide && <Label>Height</Label>}
        {wide && <Fader name="Scope height" width={fader} valueWidth={5} isTyped={false} byRatio {...HEIGHT} step={0.01} value={height} format={(by) => `${by.toFixed(1)}x`} start={FIRST.height} onChange={setHeight} />}
      </Row>
      <Row gap={1}>
        <Dropdown
          width={Math.max(12, Math.min(28, cols - 16))} value={source} onChange={(id) => setSource(id as 'master' | 'stem')}
          items={[{ id: 'master', label: 'Master' }, { id: 'stem', label: stem ? `Stem: ${stem.name}` : 'Selected stem' }]}
        />
        <Button onClick={() => setFrozen(!isFrozen)}>{isFrozen ? ' ► Go on ' : ' ■ Freeze '}</Button>
      </Row>
    </>
  )
}
