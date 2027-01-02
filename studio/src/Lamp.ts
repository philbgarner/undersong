// A small button that lights up, such as the M and the S of a mixing desk.
import { createContext, createElement, use } from 'react'
import { defineControl, toColor, type Color } from 'atomic-tui'
import { controlComponent } from 'atomic-tui/react'

interface LampProps {
  label: string
  /** The colour it has while it is lit, or null. */
  lit: string | null
  /** `isMore`: the Shift key was down. */
  onClick(isMore: boolean): void
}
interface LampStyle { text: Color; background: Color; hover: Color; focus: Color }

const Lamp = controlComponent(defineControl<LampProps, undefined, LampStyle>({
  name: 'lamp',
  style: ({ colors }) => ({ text: colors.textDim, background: colors.surfaceRaised, hover: colors.hover, focus: colors.accent }),
  measure: ({ props }) => ({ cols: props.label.length + 2, rows: 1 }),
  focusable: () => true,
  paint({ props: { label, lit }, style, cols, hovered, focused }, painter) {
    const bg = lit ? toColor(lit) : hovered ? style.hover : style.background
    painter.fill(0, 0, cols, 1, ' ', { bg })
    painter.text(1, 0, label, { fg: lit ? toColor('#101010') : focused ? style.focus : style.text, bg })
    if (focused) painter.put(0, 0, '▌', { fg: style.focus, bg })
  },
  onPointer(c, event) {
    if (event.type === 'down') return event.button === 0
    if (event.type === 'click') c.props.onClick(event.shift)
    return false
  },
  onKey(c, event) {
    if ((event.key !== 'Enter' && event.key !== ' ') || event.repeat || event.ctrl || event.alt || event.meta) return false
    c.props.onClick(event.shift)
    return true
  },
}))

const LIGHTS = { muted: '#f0a030', on: '#4fc76a', solo: '#58a6ff' } as const

/** Whether M is lit when something is muted, as in most music programs, or when it isn't. */
export const MuteLight = createContext<'muted' | 'on'>('muted')

export function MuteLamp({ isMuted, onClick }: { isMuted: boolean; onClick(): void }) {
  const when = use(MuteLight)
  return createElement(Lamp, { label: 'M', width: 3, lit: when === 'muted' ? (isMuted ? LIGHTS.muted : null) : isMuted ? null : LIGHTS.on, onClick: () => onClick() })
}

export const SoloLamp = ({ isSolo, onClick }: { isSolo: boolean; onClick(isMore: boolean): void }) =>
  createElement(Lamp, { label: 'S', width: 3, lit: isSolo ? LIGHTS.solo : null, onClick })
