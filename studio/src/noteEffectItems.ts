// The effects of single notes, as they are shown: a name, a sign on the note, and a slider.
import { NOTE_EFFECTS, type NoteEffect, type NoteEffectKind } from '../../src/synth/index.ts'
import { percent, time } from './sound.ts'

interface EffectItem {
  label: string
  /** On the first cell of the note. */
  sign: string
  /** What the slider sets. */
  slider: string
  format(amount: number): string
  /** The amount in a sentence. Left out: what the slider sets, and its value. */
  words?(amount: number): string
}

/** What an effect does to a note, such as "Vibrato: depth 0.5 st". */
export function effectText({ kind, amount }: NoteEffect): string {
  const { label, slider, format, words } = EFFECT_ITEMS[kind]
  return `${label}: ${words ? words(amount) : `${slider.toLowerCase()} ${format(amount)}`}`
}

const perSecond = (amount: number) => `${Math.round(amount)}/s`

export const EFFECT_ITEMS: Readonly<Record<NoteEffectKind, EffectItem>> = {
  slide: { label: 'Slide (portamento)', sign: '/', slider: 'Takes', format: time },
  arpeggio: { label: 'Arpeggio', sign: '♫', slider: 'Speed', format: perSecond },
  vibrato: { label: 'Vibrato', sign: '≈', slider: 'Depth', format: (amount) => `${amount.toFixed(1)} st` },
  retrigger: { label: 'Retrigger', sign: '≡', slider: 'A beat', format: (amount) => `${amount}x`, words: (amount) => `${amount}x a beat` },
  'fade-in': { label: 'Volume slide: in', sign: '<', slider: 'Over', format: percent, words: (amount) => `over ${percent(amount)} of the note` },
  'fade-out': { label: 'Volume slide: out', sign: '>', slider: 'Over', format: percent, words: (amount) => `over ${percent(amount)} of the note` },
  cut: { label: 'Note cut', sign: 'x', slider: 'After', format: percent, words: (amount) => `after ${percent(amount)} of the note` },
  delay: { label: 'Note delay', sign: '»', slider: 'Beats', format: (amount) => amount.toFixed(2), words: (amount) => `${amount.toFixed(2)} beats late` },
}

/** Times per beat that sound even. */
const REPEATS = [2, 3, 4, 6, 8, 12, 16, 24, 32]
/** These go by ratio, as hearing does. */
const BY_RATIO: ReadonlySet<NoteEffectKind> = new Set(['slide', 'arpeggio'])

/** A hit is one step long, so it needs more repeats than there are steps in a beat. `steps` is 0 for a note, which can be longer. */
const repeats = (steps: number) => REPEATS.filter((times) => times > steps)

/** Where the slider of an effect is, from 0 to 1. */
export function effectToSlider(kind: NoteEffectKind, amount: number, steps: number): number {
  if (kind === 'retrigger') {
    const all = repeats(steps)
    const at = all.findIndex((times) => times >= amount)
    return (at < 0 ? all.length - 1 : at) / (all.length - 1)
  }
  const { min, max } = NOTE_EFFECTS[kind]
  return BY_RATIO.has(kind) ? Math.log(amount / min) / Math.log(max / min) : (amount - min) / (max - min)
}

export function effectFromSlider(kind: NoteEffectKind, at: number, steps: number): number {
  if (kind === 'retrigger') {
    const all = repeats(steps)
    return all[Math.round(at * (all.length - 1))] as number
  }
  const { min, max } = NOTE_EFFECTS[kind]
  const amount = BY_RATIO.has(kind) ? min * (max / min) ** at : min + (max - min) * at
  return Math.min(max, Math.max(min, Math.round(amount * 1000) / 1000))
}
