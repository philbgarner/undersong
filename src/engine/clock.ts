import type { Grid, Quantize } from '../model/types.ts'

/** Closer to a boundary than this counts as on it: times are sums of floating-point numbers. */
const EPSILON = 1e-6

export const beatSeconds = (grid: Grid) => 60 / grid.bpm
export const barSeconds = (grid: Grid) => beatSeconds(grid) * grid.beatsPerBar

function unitSeconds(grid: Grid & { bars: number }, quantize: Quantize): number {
  if (quantize === 'now') return 0
  if (quantize === 'beat') return beatSeconds(grid)
  return barSeconds(grid) * (quantize === 'loop' ? grid.bars : 1)
}

/** The first boundary at or after `from`, for music that started at `start`. */
export function nextBoundary(grid: Grid & { bars: number }, start: number, from: number, quantize: Quantize): number {
  const unit = unitSeconds(grid, quantize)
  if (unit === 0) return from
  return start + Math.max(0, Math.ceil((from - start) / unit - EPSILON)) * unit
}

/** The start of the bar that `time` is in. */
export function barStart(grid: Grid, start: number, time: number): number {
  const bar = barSeconds(grid)
  return start + Math.max(0, Math.floor((time - start) / bar + EPSILON)) * bar
}

export interface Position {
  /** Bars since the start of the loop, from 0. */
  bar: number
  /** Beats since the start of the bar, from 0. */
  beat: number
  /** How far through the beat, from 0 to 1. */
  phase: number
  /** How often the loop has been played before. */
  loop: number
}

/** Where music that started at `start` is at `time`. Before the start: at the start. */
export function positionAt(grid: Grid & { bars: number }, start: number, time: number): Position {
  const beats = Math.max(0, (time - start) / beatSeconds(grid)) + EPSILON
  const whole = Math.floor(beats)
  const bars = Math.floor(whole / grid.beatsPerBar)
  return {
    bar: bars % grid.bars,
    beat: whole % grid.beatsPerBar,
    phase: Math.min(1, Math.max(0, beats - whole - EPSILON)),
    loop: Math.floor(bars / grid.bars),
  }
}

export interface Fit {
  /** The whole bars nearest to the length, at least 1. */
  bars: number
  /** The exact length of those. */
  seconds: number
  /** How much longer (or, below 0, shorter) the audio is. Far from 0, the BPM is probably wrong. */
  offBy: number
}

/** The loop length for audio of `duration` seconds. */
export function fitLength(grid: Grid, duration: number): Fit {
  const bar = barSeconds(grid)
  const bars = Math.max(1, Math.round(duration / bar))
  return { bars, seconds: bars * bar, offBy: duration - bars * bar }
}
