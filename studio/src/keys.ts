// Keys that count before the UI gets them: playing and stopping, and the piano.
import { useEffect, useEffectEvent } from 'react'
import { useInput } from 'atomic-tui/react'

/** Returns whether it has used the key. */
type Taker = (event: KeyboardEvent) => boolean
const takers = new Set<Taker>()

function offer(event: KeyboardEvent) {
  for (const taker of [...takers].reverse()) {
    if (!taker(event)) continue
    event.preventDefault()
    event.stopImmediatePropagation()
    return
  }
}
// The UI keeps these events from every listener that comes after its own, so these are added when the page loads.
window.addEventListener('keydown', offer, true)
window.addEventListener('keyup', offer, true)

/** The last one mounted is asked first. */
export function useKeys(take: Taker) {
  const taken = useEffectEvent(take)
  useEffect(() => {
    const taker: Taker = (event) => taken(event)
    takers.add(taker)
    return () => void takers.delete(taker)
  }, [])
}

/** Whether what is typed goes into a text field. */
export const isTyping = () => {
  const { activeElement } = document
  return activeElement instanceof HTMLInputElement || activeElement instanceof HTMLTextAreaElement
}

/**
 * Space plays and stops, wherever the keyboard is but in a text field or a dialog. Enter does too, unless a control has the
 * keyboard, or `withEnter` says that it is needed for something else.
 */
export function usePlayKeys(toggle: () => void, { enabled = true, withEnter = true }: { enabled?: boolean; withEnter?: boolean } = {}) {
  const input = useInput()
  useKeys((event) => {
    const isKey = event.code === 'Space' || (event.key === 'Enter' && withEnter && !input.focused)
    if (!enabled || !isKey || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || input.modal || isTyping()) return false
    if (event.type === 'keydown' && !event.repeat) toggle()
    return true
  })
}
