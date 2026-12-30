import { useState } from 'react'

/** A choice that this browser remembers. Storage can be blocked: then it lasts until the page is closed. */
export function useStored<T extends string>(key: string, choices: readonly T[], first: T): [T, (next: T) => void] {
  const name = `undersong-studio.${key}`
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(name)
      return choices.find((choice) => choice === stored) ?? first
    } catch {
      return first
    }
  })
  const store = (next: T) => {
    setValue(next)
    try {
      localStorage.setItem(name, next)
    } catch {
      // Nothing to be done about it.
    }
  }
  return [value, store]
}
