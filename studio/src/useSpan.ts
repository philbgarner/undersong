import { useState } from 'react'

/**
 * The part of a timeline that is on the screen, in steps. `perPage` is how many fit, and it begins at a multiple of `snap`, such as a
 * bar, or as far back as there is anything left to show.
 */
export function useSpan(total: number, perPage: number, snap: number) {
  const [first, setFirst] = useState(0)
  const last = Math.max(0, total - perPage)
  const from = Math.max(0, Math.min(last, Math.round(first / snap) * snap))
  const to = Math.min(total, from + perPage)
  return {
    from,
    to,
    /** Puts this step at the left. */
    scrollTo: (step: number) => setFirst(Math.max(0, Math.min(last, step))),
    /** Turns to the page with this step, unless it can be seen. */
    show(step: number) {
      if (step < from || step >= to) setFirst(Math.floor(step / perPage) * perPage)
    },
    /** What the scrollbar needs. */
    bar: { total, from, to, snap },
    canBack: from > 0,
    canForward: to < total,
    back: () => setFirst(Math.max(0, from - perPage)),
    forward: () => setFirst(Math.min(last, from + perPage)),
  }
}
export type Span = ReturnType<typeof useSpan>
