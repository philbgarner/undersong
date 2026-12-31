import type { Note } from './types.ts'

/**
 * The note for a key that was held while the loop played. `begin` and `end` are in steps from the start of the loop, and not whole:
 * the note goes to the steps nearest to them. The loop repeats the steps `from` up to `to`, which the note doesn't go past. A key that
 * comes just before the end is meant for the start of the next round.
 */
export function performedNote(pitch: number, begin: number, end: number, { from, to }: { from: number; to: number }): Note {
  // One just before the very start, after a count-in, is meant for it too.
  const near = Math.max(0, Math.round(begin))
  const step = near >= to ? from : near
  return { step, length: Math.max(1, Math.min(to - step, Math.round(end) - near)), pitch, volume: 1 }
}
