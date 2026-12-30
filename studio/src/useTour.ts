import { useState } from 'react'

const KEY = 'undersong-studio.tour'
const HIDDEN = 'hidden'

// Storage can be blocked. Then the tour shows every time.
function readHidden(): boolean {
  try {
    return localStorage.getItem(KEY) === HIDDEN
  } catch {
    return false
  }
}

function writeHidden(hidden: boolean) {
  try {
    if (hidden) localStorage.setItem(KEY, HIDDEN)
    else localStorage.removeItem(KEY)
  } catch {
    // Nothing to be done about it.
  }
}

export interface TourStep {
  title: string
  text: string
}

/** A tour of a few steps that opens by itself until the user ticks "Don't show tour again". */
export function useTour(steps: readonly TourStep[]) {
  const [hidden, setHidden] = useState(readHidden)
  const [open, setOpen] = useState(!hidden)
  const [index, setIndex] = useState(0)
  const last = steps.length - 1

  return {
    open,
    step: steps[index],
    number: index + 1,
    count: steps.length,
    isFirst: index === 0,
    isLast: index === last,
    hidden,
    /** Remembered at once, but doesn't close the tour. */
    setHidden(next: boolean) {
      setHidden(next)
      writeHidden(next)
    },
    /** Opens it at the first step, also when it is hidden. */
    start() {
      setIndex(0)
      setOpen(true)
    },
    back: () => setIndex((old) => Math.max(0, old - 1)),
    next: () => setIndex((old) => Math.min(last, old + 1)),
    close: () => setOpen(false),
  }
}
