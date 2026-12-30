import { useState } from 'react'
import { useStored } from './useStored.ts'

const SHOWING = ['shown', 'hidden'] as const

export interface TourStep {
  title: string
  text: string
}

/** A tour of a few steps that opens by itself until the user ticks "Don't show tour again". */
export function useTour(steps: readonly TourStep[]) {
  const [showing, setShowing] = useStored('tour', SHOWING, 'shown')
  const hidden = showing === 'hidden'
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
    setHidden: (next: boolean) => setShowing(next ? 'hidden' : 'shown'),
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
