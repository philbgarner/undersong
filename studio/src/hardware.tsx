// How the synth looks: dark hardware in every colour scheme, with the accent of the scheme on what moves.
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { mixColor, toColor, unpackColor, type Color } from 'atomic-tui'
import { Panel, Row, useTheme } from 'atomic-tui/react'

export const METAL = { plate: '#1b1b1d', slot: '#0a0a0b', ink: '#e6e2d6', dim: '#a09c92', edge: '#4a4a4e' } as const

const PLATE_STYLE = { background: toColor(METAL.plate), border: toColor(METAL.edge), title: toColor(METAL.dim) }
export const LABEL_STYLE = { text: toColor(METAL.ink), background: toColor(METAL.plate) }
export const FIELD_STYLE = { text: toColor(METAL.ink), background: toColor('#101011'), focusBackground: toColor('#000000') }

/** Of a value that can't be changed now. */
export const OFF_STYLE = { ...LABEL_STYLE, text: toColor(METAL.dim) }
export const RADIO_STYLE = { text: toColor(METAL.ink), background: toColor(METAL.plate) }

const shareOf = (color: Color) => {
  const { r, g, b } = unpackColor(color)
  return (0.3 * r + 0.59 * g + 0.11 * b) / 255
}

/** The accent, light enough to be seen on the dark. */
export function useAccent(): string {
  let color = toColor(useTheme().colors.accent)
  while (shareOf(color) < 0.55) color = mixColor(color, '#ffffff', 0.15)
  const { r, g, b } = unpackColor(color)
  return `rgb(${r} ${g} ${b})`
}

/** The metal that all knobs and faders are made of. Once in the page. */
export function MetalDefs() {
  return createPortal(
    <svg width={0} height={0} style={{ position: 'absolute' }} aria-hidden>
      <defs>
        <linearGradient id="metal-rim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#55555a" />
          <stop offset="1" stopColor="#0c0c0d" />
        </linearGradient>
        <radialGradient id="metal-cap" cx="0.4" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#48484d" />
          <stop offset="0.6" stopColor="#29292c" />
          <stop offset="1" stopColor="#161618" />
        </radialGradient>
        <linearGradient id="metal-fader" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5a5a60" />
          <stop offset="0.45" stopColor="#2b2b2e" />
          <stop offset="0.55" stopColor="#232326" />
          <stop offset="1" stopColor="#3c3c40" />
        </linearGradient>
        {/* By dB: yellow from -12, red from -3. */}
        <linearGradient id="meter-fill" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#2f9e4f" />
          <stop offset="0.74" stopColor="#5fd35f" />
          <stop offset="0.8" stopColor="#e8c53a" />
          <stop offset="0.93" stopColor="#f0a030" />
          <stop offset="0.96" stopColor="#ff3b30" />
        </linearGradient>
      </defs>
    </svg>,
    document.body,
  )
}

/** The columns of a plate around what is in it: its frame and a cell on each side. */
export const PLATE_EDGE = 4

export interface PlateItem {
  title: string
  /** Of what is in it, in columns. */
  inside: number
  content: ReactNode
}

/** The parts of the hardware next to each other, in as many rows as they need. */
export function Plates({ items, room, height }: { items: readonly PlateItem[]; room: number; height: number }) {
  return plateRows(items, room).map((row) => (
    <Row key={row[0]?.title} gap={1}>
      {row.map(({ title, inside, content }) => (
        <Panel key={title} title={title} style={PLATE_STYLE} width={Math.min(room, inside + PLATE_EDGE)} height={height + 2}>
          <Row>
            <Pad />
            {content}
          </Row>
        </Panel>
      ))}
    </Row>
  ))
}

const Pad = () => <Row width={1} />

export function plateRows<T extends Pick<PlateItem, 'inside'>>(items: readonly T[], room: number): T[][] {
  const rows: T[][] = []
  let left = 0
  for (const item of items) {
    const cols = item.inside + PLATE_EDGE + 1
    if (rows.length === 0 || cols > left + 1) {
      rows.push([])
      left = room
    }
    rows.at(-1)?.push(item)
    left -= cols
  }
  return rows
}
