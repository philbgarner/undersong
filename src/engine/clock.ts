import type { Grid, Quantize } from '../model/types.ts'
import { BPM_MAX, BPM_MIN } from '../model/validate.ts'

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

export interface GridGuess {
  bpm: number
  /** The length of the longest audio at that BPM. */
  bars: number
}

/** Further from whole bars than this, a BPM doesn't fit. In seconds: files are often some milliseconds off. */
const GUESS_SLACK = 0.02
/** Where most music is. */
const USUAL_BPM = { from: 70, to: 180, middle: 120 }

/**
 * The BPMs at which audio of all these lengths is a whole number of bars, the likeliest first. It knows only the lengths:
 * 8 seconds is 4 bars at 120 BPM, but also 3 bars at 90. Empty when nothing fits all of them.
 */
export function guessGrids(durations: readonly number[], beatsPerBar: number): GridGuess[] {
  const longest = Math.max(0, ...durations)
  if (!(Math.min(...durations) > 0) || !Number.isFinite(longest)) return []
  const minuteBeats = (bars: number) => (bars * beatsPerBar * 60) / longest
  const guesses = new Map<number, GridGuess & { doubt: number }>()
  for (let bars = 1; minuteBeats(bars) <= BPM_MAX; bars++) {
    const exact = minuteBeats(bars)
    // A whole BPM if the length allows it, as most music has one.
    const whole = Math.round(exact)
    const isWhole = whole > 0 && Math.abs(fitLength({ bpm: whole, beatsPerBar }, longest).offBy) <= GUESS_SLACK
    const bpm = isWhole ? whole : Math.round(exact * 100) / 100
    if (bpm < BPM_MIN || bpm > BPM_MAX) continue
    const fits = durations.map((duration) => fitLength({ bpm, beatsPerBar }, duration))
    if (fits.some(({ offBy }) => Math.abs(offBy) > GUESS_SLACK)) continue
    const odd = fits.filter((fit) => !Number.isInteger(Math.log2(fit.bars))).length / fits.length
    const unusual = bpm < USUAL_BPM.from || bpm > USUAL_BPM.to ? 3 : 0
    const doubt = odd * 2 + unusual + (isWhole ? 0 : 1) + Math.abs(Math.log2(bpm / USUAL_BPM.middle))
    const known = guesses.get(bpm)
    if (!known || doubt < known.doubt) guesses.set(bpm, { bpm, bars, doubt })
  }
  return [...guesses.values()].sort((a, b) => a.doubt - b.doubt).map(({ bpm, bars }) => ({ bpm, bars }))
}
