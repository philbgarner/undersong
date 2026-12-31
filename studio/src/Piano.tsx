// A piano for the keys of the computer. It is drawn as real graphics, over cells that are kept free for it.
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { unpackColor, type Color } from 'atomic-tui'
import { useInput, useTheme } from 'atomic-tui/react'
import { isTyping, useKeys } from './keys.ts'
import { Overlay } from './Overlay.tsx'
import { keyPitch, OCTAVE_DOWN, OCTAVE_UP, PIANO_KEYS, startAt, type PianoKey } from './pianoKeys.ts'

const OCTAVE = 12

interface PianoSound {
  /** How many drums there are, or null for an instrument. */
  drums: number | null
  /** Where the first key begins at first, as a pitch. */
  low: number
  /** Begins a note, which goes on until the function it returns is called. */
  onHold(pitch: number): () => void
}

export interface PianoState {
  /** The pitch of the first key. */
  start: number
  /** The codes of the keys that are down. */
  down: ReadonlySet<string>
  shift(octaves: number): void
  press(key: PianoKey, by: string): void
  release(by: string): void
}

/** Listens to the keys, also while the piano is not on the screen. */
export function usePiano({ drums, low, onHold }: PianoSound): PianoState {
  const input = useInput()
  const [start, setStart] = useState(() => startAt(low))
  const [down, setDown] = useState<ReadonlySet<string>>(new Set())
  /** What ends each note, by what holds it: the code of a key, or the mouse. */
  const held = useRef(new Map<string, { code: string; end(): void }>())
  const show = () => setDown(new Set([...held.current.values()].map(({ code }) => code)))

  const release = (by: string) => {
    held.current.get(by)?.end()
    if (held.current.delete(by)) show()
  }
  const press = (key: PianoKey, by: string) => {
    release(by)
    const pitch = keyPitch(key, start, drums)
    if (pitch === null) return
    held.current.set(by, { code: key.code, end: onHold(pitch) })
    show()
  }
  const shift = (octaves: number) => setStart((old) => Math.max(0, Math.min(108, old + octaves * OCTAVE)))

  useKeys((event) => {
    if (event.type === 'keyup') {
      const isHeld = held.current.has(event.code)
      release(event.code)
      return isHeld
    }
    if (event.ctrlKey || event.altKey || event.metaKey || input.modal || isTyping()) return false
    const octave = event.code === OCTAVE_UP ? 1 : event.code === OCTAVE_DOWN ? -1 : 0
    const key = PIANO_KEYS.find(({ code }) => code === event.code)
    if (!key && !octave) return false
    if (event.repeat) return true
    if (key) press(key, key.code)
    else if (drums === null) shift(octave)
    return true
  })

  const releaseAll = useEffectEvent(() => {
    for (const by of [...held.current.keys()]) release(by)
  })
  useEffect(() => {
    // The page isn't told when a key comes up while another window has the keyboard.
    const leave = () => releaseAll()
    const notes = held.current
    window.addEventListener('blur', leave)
    return () => {
      window.removeEventListener('blur', leave)
      for (const { end } of notes.values()) end()
      notes.clear()
    }
  }, [])

  return { start, down, shift, press, release }
}

/** What is printed on the keys, where the browser knows it. */
function useLabels(): ReadonlyMap<string, string> {
  const [labels, setLabels] = useState<ReadonlyMap<string, string>>(new Map())
  useEffect(() => {
    const { keyboard } = navigator as Navigator & { keyboard?: { getLayoutMap?(): Promise<ReadonlyMap<string, string>> } }
    let isGone = false
    keyboard?.getLayoutMap?.().then((map) => !isGone && setLabels(map), () => {})
    return () => void (isGone = true)
  }, [])
  return labels
}

const cssOf = (color: Color) => {
  const { r, g, b } = unpackColor(color)
  return `rgb(${r} ${g} ${b})`
}

const WHITE = { width: 50, height: 120 }
const BLACK = { width: 32, height: 72 }
const BESIDE = 86
const whites = PIANO_KEYS.filter(({ isBlack }) => !isBlack)
const SIZE = { width: BESIDE + whites.length * WHITE.width + 2, height: WHITE.height + 2 }

interface PianoProps {
  piano: PianoState
  rows: number
  /** What a key plays, for its name. Null: nothing. */
  nameOf(key: PianoKey): string | null
  isKit: boolean
}

export function Piano({ piano, rows, nameOf, isKit }: PianoProps) {
  const { colors } = useTheme()
  const labels = useLabels()

  const labelOf = ({ code, label }: Pick<PianoKey, 'code' | 'label'>) => (labels.get(code) ?? label).toUpperCase()
  const press = (key: PianoKey) => (event: React.PointerEvent<SVGElement>) => {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    piano.press(key, `pointer-${event.pointerId}`)
  }
  const release = (event: React.PointerEvent) => piano.release(`pointer-${event.pointerId}`)
  const drawKey = (key: PianoKey) => {
    const before = whites.filter(({ up }) => up < key.up).length
    const { width, height } = key.isBlack ? BLACK : WHITE
    const x = BESIDE + before * WHITE.width - (key.isBlack ? BLACK.width / 2 : 0)
    const isDown = piano.down.has(key.code)
    const name = nameOf(key)
    const fill = isDown ? 'var(--piano-down)' : key.isBlack ? (name === null ? '#555' : '#111') : name === null ? '#999' : '#f4f4f0'
    const ink = key.isBlack ? '#fff' : '#111'
    return (
      <g key={key.code} onPointerDown={press(key)} onPointerUp={release} onPointerCancel={release} style={{ cursor: 'pointer' }}>
        <rect x={x + 1} y={1} width={width - 2} height={height} rx={4} fill={fill} stroke="#111" />
        <text x={x + width / 2} y={height - 10} fill={ink} fontSize={key.isBlack ? 15 : 17} fontWeight="bold" textAnchor="middle">{labelOf(key)}</text>
        {name !== null && <text x={x + width / 2} y={key.isBlack ? 18 : height - 30} fill={ink} opacity={0.75} fontSize={isKit ? 9 : 11} textAnchor="middle">{name}</text>}
      </g>
    )
  }
  const octave = (label: string, code: string, by: number, y: number) => (
    <g onPointerDown={() => piano.shift(by)} style={{ cursor: 'pointer' }}>
      <rect x={2} y={y} width={BESIDE - 14} height={52} rx={4} fill="var(--piano-octave)" />
      <text x={10} y={y + 34} fill="var(--piano-ink)" fontSize={17} fontWeight="bold">{labelOf({ code, label })}</text>
      <text x={BESIDE - 20} y={y + 32} fill="var(--piano-ink)" fontSize={12} textAnchor="end">{by > 0 ? 'oct +' : 'oct -'}</text>
    </g>
  )
  const vars = { '--piano-down': cssOf(colors.accent), '--piano-octave': cssOf(colors.accent), '--piano-ink': cssOf(colors.accentText) }
  return (
    <Overlay width="fill" height={rows} style={vars as React.CSSProperties}>
      <svg role="group" aria-label="Piano" viewBox={`0 0 ${SIZE.width} ${SIZE.height}`} preserveAspectRatio="xMinYMid meet" width="100%" height="100%" fontFamily="system-ui, sans-serif">
        {!isKit && octave('X', OCTAVE_UP, 1, 4)}
        {!isKit && octave('Z', OCTAVE_DOWN, -1, 64)}
        {whites.map(drawKey)}
        {PIANO_KEYS.filter(({ isBlack }) => isBlack).map(drawKey)}
      </svg>
    </Overlay>
  )
}
