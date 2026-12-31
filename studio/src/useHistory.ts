import { useRef, useState } from 'react'

const UNDO_STEPS = 200

/** What an editor edits, with the way back. */
export function useHistory<T>(value: T, onChange: (value: T) => void) {
  const [past, setPast] = useState<readonly T[]>([])
  const last = useRef<string | null>(null)
  return {
    canUndo: past.length > 0,
    /** Changes with the same `group` in a row, such as those of one slider, are undone together. */
    change(next: T, group: string | null = null) {
      if (next === value) return
      if (group === null || group !== last.current) setPast((old) => [...old, value].slice(-UNDO_STEPS))
      last.current = group
      onChange(next)
    },
    /** Takes back the changes of this group, if they were the last. */
    cancel(group: string) {
      if (last.current === group) this.undo()
    },
    undo() {
      const before = past.at(-1)
      if (before === undefined) return
      last.current = null
      setPast(past.slice(0, -1))
      onChange(before)
    },
  }
}
