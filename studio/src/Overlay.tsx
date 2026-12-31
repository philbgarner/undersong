// Real graphics over the cells of the screen. The cells are kept free for them, and are what has the keyboard.
import { createContext, useContext, useEffect, useRef, type CSSProperties, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { defineControl, type UiKeyEvent, type UiNode } from 'atomic-tui'
import { controlComponent, useTui } from 'atomic-tui/react'

interface PlaceProps {
  /** Returns whether it has used the key. Left out: it never gets the keyboard. */
  onKey?(event: UiKeyEvent): boolean
  onFocused?(has: boolean): void
}

const Place = controlComponent(defineControl<PlaceProps>({
  name: 'overlayPlace',
  focusable: (c) => c.props.onKey !== undefined,
  onKey: (c, event) => c.props.onKey?.(event) ?? false,
  onFocus: (c) => c.props.onFocused?.(true),
  onBlur: (c) => c.props.onFocused?.(false),
}))

const isWithin = (node: UiNode | null, owner: UiNode): boolean => node !== null && (node === owner || isWithin(node.parent, owner))

/** Puts a box where its cells are, without those that something else is in front of, such as a dialog or an open list. */
function follow({ renderer, layers, ui }: ReturnType<typeof useTui>, node: UiNode, box: HTMLElement, last: { key: string }) {
  const { rect, clip, shown } = node
  let owner: UiNode | null = node
  while (owner && !owner.layer) owner = owner.parent
  const layer = owner?.layer
  const first = renderer.cellToClient(rect.x, rect.y)
  const { width, height } = first
  let path = ''
  if (shown && layer?.visible) {
    for (let y = clip.y; y < clip.y + clip.rows; y++) {
      let from: number | null = null
      for (let x = clip.x; x <= clip.x + clip.cols; x++) {
        const hit = x < clip.x + clip.cols ? layers.hitTest(x, y) : undefined
        const isFree = hit !== undefined && (hit === null || hit.layer === layer)
        if (isFree) from ??= x
        else if (from !== null) {
          path += `M${(from - rect.x) * width} ${(y - rect.y) * height}H${(x - rect.x) * width}V${(y - rect.y + 1) * height}H${(from - rect.x) * width}Z`
          from = null
        }
      }
    }
  }
  const { modal } = ui.input ?? {}
  const isBlocked = Boolean(modal && !isWithin(node, modal))
  const key = `${first.x} ${first.y} ${width} ${height} ${rect.cols} ${rect.rows} ${layer?.opacity} ${isBlocked} ${path}`
  if (key === last.key) return
  last.key = key
  Object.assign(box.style, {
    display: path ? 'block' : 'none', left: `${first.x}px`, top: `${first.y}px`, width: `${width * rect.cols}px`, height: `${height * rect.rows}px`,
    clipPath: path && `path("${path}")`, opacity: `${layer?.opacity ?? 1}`, pointerEvents: isBlocked ? 'none' : 'auto',
  })
}

/** All of them move in one go, once per frame: cells can move at any time, such as when what is around them is scrolled. */
const followers = new Set<() => void>()
let request = 0
function followAll() {
  for (const one of followers) one()
  request = followers.size > 0 ? requestAnimationFrame(followAll) : 0
}

/** Told when the pointer comes over graphics, and leaves them: the cells below don't notice. */
export const OnOver = createContext<(isOver: boolean) => void>(() => {})

interface OverlayProps extends PlaceProps {
  ref?: Ref<UiNode>
  width: number | 'fill'
  height: number
  style?: CSSProperties
  children: ReactNode
}

export function Overlay({ ref, style, children, ...place }: OverlayProps) {
  const tui = useTui()
  const onOver = useContext(OnOver)
  const node = useRef<UiNode | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const last = { key: '' }
    const one = () => {
      if (node.current && box.current) follow(tui, node.current, box.current, last)
    }
    followers.add(one)
    if (!request) followAll()
    return () => void followers.delete(one)
  }, [tui])
  return (
    <>
      <Place
        ref={(now) => {
          node.current = now
          if (typeof ref === 'function') ref(now)
          else if (ref) ref.current = now
        }}
        {...place}
      />
      {createPortal(<div ref={box} onPointerEnter={() => onOver(true)} onPointerLeave={() => onOver(false)} style={{ position: 'fixed', display: 'none', touchAction: 'none', userSelect: 'none', ...style }}>{children}</div>, document.body)}
    </>
  )
}
