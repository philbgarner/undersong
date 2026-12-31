// The click of a metronome, for playing along.
import type { Grid } from '../model/types.ts'

/** The first beat of a bar is higher than the others. */
const HERTZ = { bar: 1760, beat: 1175 }
const SECONDS = 0.04
/** After this long a click is at a third. */
const FALL = 0.006

/** A click on every whole beat, from the beat `from` up to but not including `to`. Beats before 0 are those of a count-in. */
export function clickTrack(grid: Grid, from: number, to: number, sampleRate: number): Float32Array<ArrayBuffer> {
  const beatFrames = (60 / grid.bpm) * sampleRate
  const track = new Float32Array(Math.ceil((to - from) * beatFrames - 1e-3))
  const frames = Math.min(Math.round(SECONDS * sampleRate), Math.floor(beatFrames))
  // A beat that is a hair before `from` after rounding is the one there.
  for (let beat = Math.ceil(from - 1e-6); beat < to - 1e-6; beat++) {
    const at = Math.max(0, Math.round((beat - from) * beatFrames))
    const hertz = beat % grid.beatsPerBar === 0 ? HERTZ.bar : HERTZ.beat
    for (let i = 0; i < frames && at + i < track.length; i++) {
      const time = i / sampleRate
      // To nothing at its end, so that it stops without a noise of its own.
      track[at + i] = Math.sin(2 * Math.PI * hertz * time) * Math.exp(-time / FALL) * (1 - i / frames)
    }
  }
  return track
}
