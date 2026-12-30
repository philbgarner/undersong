// Four loops made with the synth, so that the studio has something to play, and to edit, without anyone's music. In A minor, 4 bars.
import { createPattern, PRESETS, type Note, type Pattern, type Preset } from '../../src/synth/index.ts'

const STEPS = 16
const BARS = [0, 1, 2, 3]

const preset = (id: string) => PRESETS.find((one) => one.id === id) as Preset
const loop = (id: string, notes: Note[]): Pattern => createPattern(preset(id), { scale: 'minor', notes })
const note = (step: number, pitch: number, length: number, volume = 1): Note => ({ step, pitch, length, volume })

const [KICK, SNARE, HAT, OPEN_HAT] = [0, 1, 3, 4]
const drums = BARS.flatMap((bar) => {
  const at = bar * STEPS
  const kicks = [0, 7, 10].map((step) => note(at + step, KICK, 1, step === 7 ? 0.6 : 1))
  const snares = [4, 12].map((step) => note(at + step, SNARE, 1))
  const hats = [0, 2, 4, 6, 8, 10, 12].map((step) => note(at + step, HAT, 1, step % 4 === 0 ? 0.6 : 1))
  return [...kicks, ...snares, ...hats, note(at + 14, OPEN_HAT, 1), ...(bar === 3 ? [note(at + 15, SNARE, 1, 0.5)] : [])]
})

/** Am, F, C, G. */
const ROOTS = [33, 41, 36, 43]
const bass = ROOTS.flatMap((root, bar) => [[0, 5], [6, 3], [10, 2], [13, 3]].map(([step = 0, length = 1], i) => note(bar * STEPS + step, i === 2 ? root + 12 : root, length)))

/** In steps of two; 0 is a rest. */
const TUNE = [69, 0, 72, 74, 76, 0, 74, 72, 69, 0, 0, 65, 67, 69, 0, 0, 67, 0, 72, 74, 76, 0, 79, 76, 74, 0, 0, 71, 67, 71, 0, 0]
const tune = TUNE.flatMap((pitch, i) => (pitch ? [note(i * 2, pitch, 2, i % 4 === 0 ? 1 : 0.8)] : []))

const CHORDS = [[57, 60, 64], [57, 60, 65], [55, 60, 64], [55, 59, 62]]
const pad = CHORDS.flatMap((chord, bar) => chord.map((pitch) => note(bar * STEPS, pitch, STEPS)))

export const demoLoops = (): { name: string; pattern: Pattern }[] => [
  { name: 'demo drums', pattern: loop('drums', drums) },
  { name: 'demo bass', pattern: loop('bass', bass) },
  { name: 'demo tune', pattern: loop('pluck', tune) },
  { name: 'demo pad', pattern: loop('pad', pad) },
]
