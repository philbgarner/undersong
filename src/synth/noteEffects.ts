// What one note can do that the others don't, as in a tracker.
import type { Range } from './presets.ts'
import type { NoteEffect, NoteEffectKind } from './types.ts'

export interface NoteEffectInfo extends Range {
  /** The amount to begin with. */
  start: number
  /** Whether a drum can have it too. */
  drums: boolean
}

/** What the amount of each effect can be. The units are with NoteEffectKind. */
export const NOTE_EFFECTS: Readonly<Record<NoteEffectKind, NoteEffectInfo>> = {
  slide: { min: 0.02, max: 1, start: 0.12, drums: false },
  arpeggio: { min: 4, max: 40, start: 16, drums: false },
  vibrato: { min: 0.1, max: 2, start: 0.5, drums: false },
  retrigger: { min: 2, max: 32, start: 8, drums: true },
  'fade-in': { min: 0.1, max: 1, start: 1, drums: true },
  'fade-out': { min: 0.1, max: 1, start: 1, drums: true },
  cut: { min: 0.05, max: 0.95, start: 0.5, drums: true },
  delay: { min: 0.02, max: 0.33, start: 0.08, drums: true },
}

export const NOTE_EFFECT_KINDS = Object.keys(NOTE_EFFECTS) as readonly NoteEffectKind[]

/** Whether a note, or a drum, can have this effect. */
export function isNoteEffectGood({ kind, amount }: NoteEffect, isDrum: boolean): boolean {
  if (!Object.hasOwn(NOTE_EFFECTS, kind)) return false
  const { min, max, drums } = NOTE_EFFECTS[kind]
  return amount >= min && amount <= max && (drums || !isDrum) && (kind !== 'retrigger' || Number.isInteger(amount))
}
