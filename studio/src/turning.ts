// How far a knob or a fader is, and what it is set to when it is moved. Places are from 0 to 1.

export interface Turn {
  min: number
  max: number
  /** Of the arrow keys. With `byRatio` it is a part of the whole way. */
  step: number
  /** Hearing goes by ratios, so times and frequencies do too. */
  byRatio?: boolean
}

/** How much smaller the steps are while Shift is held. */
export const FINE = 0.1
/** The part of the way on which a control with a plus and a minus side stays at zero. */
const REST = 0.08
/** The wheel goes the whole way in about this many notches. */
const NOTCHES = 50
/** A knob points from here to as far on the other side, in degrees from the top. */
const SWEEP = 135

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
export const hasMiddle = ({ min, max }: Turn) => min < 0 && max > 0

export function placeOf({ min, max, byRatio }: Turn, value: number): number {
  return clamp(byRatio ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min), 0, 1)
}

/** Round numbers are easier to read and to find again. */
function round({ min, max, step, byRatio }: Turn, value: number, isFine: boolean): number {
  const size = isFine ? step * FINE : step
  const near = byRatio ? Number(value.toPrecision(isFine ? 4 : 3)) : Number((Math.round(value / size) * size).toFixed(6))
  return clamp(near, min, max)
}

export function valueAt(turn: Turn, place: number, isFine = false): number {
  const { min, max, byRatio } = turn
  const at = clamp(place, 0, 1)
  return round(turn, byRatio ? min * (max / min) ** at : min + (max - min) * at, isFine)
}

/** How far the mouse has gone for a value, from 0 to 1. Not the place itself where there is a rest at zero. */
export function travelOf(turn: Turn, value: number): number {
  const place = placeOf(turn, value)
  if (!hasMiddle(turn)) return place
  const zero = placeOf(turn, 0)
  return place * (1 - REST) + (value === 0 ? REST / 2 : place > zero ? REST : 0)
}

export function valueAfter(turn: Turn, travel: number, isFine = false): number {
  if (!hasMiddle(turn)) return valueAt(turn, travel, isFine)
  const zero = placeOf(turn, 0) * (1 - REST)
  if (travel >= zero && travel <= zero + REST) return 0
  return valueAt(turn, (travel < zero ? travel : travel - REST) / (1 - REST), isFine)
}

/** The value so many steps further. */
export function stepped(turn: Turn, value: number, steps: number, isFine = false): number {
  const by = steps * turn.step * (isFine ? FINE : 1)
  return turn.byRatio ? valueAt(turn, placeOf(turn, value) + by, isFine) : round(turn, value + by, isFine)
}

/** The steps of one notch of the wheel. */
export const notchSteps = ({ min, max, step, byRatio }: Turn) => Math.max(1, Math.round((byRatio ? 1 : max - min) / step / NOTCHES))

/** In degrees from the top. */
export const angleAt = (place: number) => SWEEP * (2 * place - 1)
