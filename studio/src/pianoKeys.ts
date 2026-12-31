// Which key of the computer plays which note, as in most music programs: the middle row is the white keys, the row above the black.

export interface PianoKey {
  /** Its place on the keyboard, whatever is printed on it. */
  code: string
  /** What is printed there on an English keyboard. */
  label: string
  /** In semitones above the C it begins with. */
  up: number
  isBlack: boolean
}

const key = (code: string, label: string, up: number, isBlack = false): PianoKey => ({ code, label, up, isBlack })

export const PIANO_KEYS: readonly PianoKey[] = [
  key('KeyA', 'A', 0), key('KeyW', 'W', 1, true), key('KeyS', 'S', 2), key('KeyE', 'E', 3, true), key('KeyD', 'D', 4), key('KeyF', 'F', 5),
  key('KeyT', 'T', 6, true), key('KeyG', 'G', 7), key('KeyY', 'Y', 8, true), key('KeyH', 'H', 9), key('KeyU', 'U', 10, true), key('KeyJ', 'J', 11),
  key('KeyK', 'K', 12), key('KeyO', 'O', 13, true), key('KeyL', 'L', 14), key('KeyP', 'P', 15, true), key('Semicolon', ';', 16), key('Quote', "'", 17),
]
export const OCTAVE_DOWN = 'KeyZ'
export const OCTAVE_UP = 'KeyX'

const OCTAVE = 12
const HIGHEST = 127
/** The C at or below a pitch, so far from the ends that every key has a note. */
export const startAt = (pitch: number) => Math.max(0, Math.min(108, Math.floor(pitch / OCTAVE) * OCTAVE))
/** What a key plays when the first one plays `start`. Null: nothing. Drums are in order from the first key on. */
export function keyPitch({ up }: PianoKey, start: number, drums: number | null): number | null {
  if (drums !== null) return up < drums ? up : null
  return start + up <= HIGHEST ? start + up : null
}
