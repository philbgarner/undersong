// What a level meter shows: it jumps up with the sound and falls slowly, and marks the highest level for a moment.

/** The quietest that shows, in dB below full. */
const FLOOR = 54
/** How fast it falls, as a part of its length a second. */
const FALL = 0.7
/** How long the mark of the highest level stays, in seconds. */
const HOLD = 1.2

/** Where a level is on the meter, from 0 to 1. It goes by dB, as ears do. */
export const levelPlace = (peak: number) => (peak <= 0 ? 0 : Math.min(1, Math.max(0, 1 + (20 * Math.log10(peak)) / FLOOR)))

export interface Level {
  place: number
  /** The mark of the highest level, and when it got there. */
  held: number
  heldAt: number
  /** It was too loud at some time, until someone says that they have seen it. */
  clipped: boolean
  time: number
}
export const SILENT: Level = { place: 0, held: 0, heldAt: 0, clipped: false, time: 0 }

/** The level at a time in seconds, when this is its highest sample. */
export function nextLevel(old: Level, peak: number, time: number): Level {
  const fallen = Math.max(0, time - old.time) * FALL
  const now = levelPlace(peak)
  const place = Math.max(now, old.place - fallen)
  const isHigher = now >= old.held
  const held = isHigher ? now : time - old.heldAt > HOLD ? Math.max(place, old.held - fallen) : old.held
  return { place, held, heldAt: isHigher ? time : old.heldAt, clipped: old.clipped || peak >= 1, time }
}
