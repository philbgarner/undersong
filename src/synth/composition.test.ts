import { describe, expect, it } from 'vitest'
import { DEFAULT_ECHO, DEFAULT_REVERB } from '../effects/effects.ts'
import { parseProject, serializeProject } from '../model/project.ts'
import {
  createComposition, isHeard, mixComposition, removeTrack, setCompositionBars, setHeard, setTrackVolume, usedAssets, validateComposition,
  type Composition, type Ingredient,
} from './index.ts'

const RATE = 8000
/** A bar is 2 seconds, or 16000 samples. */
const grid = { bpm: 120, beatsPerBar: 4 }
const BAR = 2 * RATE
const effects = { echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB }
const sound = (bars: number, value: (i: number) => number, sent: Partial<Ingredient> = {}): Ingredient => ({
  channels: [Float32Array.from({ length: bars * BAR }, (_, i) => value(i))], echo: 0, reverb: 0, ...sent,
})
const mix = (composition: Composition, sounds: Record<string, Ingredient>, at = grid) =>
  mixComposition(composition, at, RATE, new Map(Object.entries(sounds)), effects)
const a = { asset: 'a', volume: 1 }
const biggestStep = (side: Float32Array) => side.reduce((most, value, i) => Math.max(most, Math.abs(value - side.at(i - 1)!)), 0)

describe('editing', () => {
  const some = setHeard(createComposition(4), a, 2, 1, true)

  it('lets sounds in and out, whole bars at a time', () => {
    expect(some.tracks).toEqual([{ asset: 'a', volume: 1, bars: [1, 2] }])
    expect([isHeard(some, 'a', 1), isHeard(some, 'a', 3), isHeard(some, 'b', 1)]).toEqual([true, false, false])
    expect(setHeard(some, a, 2, 9, false).tracks[0]!.bars).toEqual([1])
    expect(setHeard(some, a, 1, 2, true)).toBe(some)
    expect(usedAssets(setTrackVolume(some, 'b', 0.5))).toEqual(['a'])
    expect(removeTrack(some, 'a').tracks).toEqual([])
  })

  it('repeats when it gets longer', () => {
    const long = setCompositionBars(some, 8)
    expect(long.tracks[0]!.bars).toEqual([1, 2, 5, 6])
    expect(setCompositionBars(long, 2).tracks[0]!.bars).toEqual([1])
  })

  it('names what is wrong', () => {
    const known = new Set(['a'])
    expect(validateComposition(some, known)).toEqual([])
    expect(validateComposition({ ...some, bars: 0 }, known).length).toBeGreaterThan(0)
    expect(validateComposition({ ...some, tracks: [...some.tracks, { asset: 'x', volume: -1, bars: [2, 2] }] }, known)).toHaveLength(3)
  })

  it('is saved, but never with another composition in it', () => {
    const project = { assets: [{ id: 'a', file: 'a.ogg' }, { id: 'c', file: 'c.ogg', composition: some }], cues: [] }
    expect(parseProject(serializeProject(project)).assets).toEqual(project.assets)
    const nested = { id: 'd', file: 'd.ogg', composition: setHeard(createComposition(1), { asset: 'c', volume: 1 }, 0, 0, true) }
    expect(() => serializeProject({ ...project, assets: [...project.assets, nested] })).toThrow(/can't play "c"/)
  })
})

describe('mixing', () => {
  it('plays each sound in its bars, and repeats short ones', () => {
    const composition = setHeard(setHeard(createComposition(4), a, 0, 3, true), { asset: 'b', volume: 0.5 }, 2, 2, true)
    const [left, right] = mix(composition, { a: sound(2, (i) => (i < BAR ? 0.1 : 0.2)), b: sound(1, () => 0.4) })
    expect(left).toHaveLength(4 * BAR)
    const middles = [0, 1, 2, 3].map((bar) => left[(bar + 0.5) * BAR]!)
    ;[0.1, 0.2, 0.3, 0.2].forEach((value, i) => expect(middles[i]).toBeCloseTo(value))
    expect(right).toEqual(left)
  })

  it('keeps the first beat whole, and lets nothing of the next one through', () => {
    const click = sound(1, (i) => (i === 0 ? 1 : 0))
    const [left] = mix(setHeard(createComposition(3), a, 1, 1, true), { a: click })
    expect([left[0], left[BAR], left[2 * BAR]]).toEqual([0, 1, 0])
  })

  it('makes no jump where a sound comes in, goes, or is cut off by the end', () => {
    const slow = (i: number) => 0.5 * Math.cos((2 * Math.PI * 3.5 * i) / BAR)
    for (const composition of [setHeard(createComposition(4), a, 1, 2, true), setHeard(createComposition(3), a, 0, 2, true)]) {
      expect(biggestStep(mix(composition, { a: sound(2, slow) })[0])).toBeLessThan(0.05)
    }
  })

  it('is the sound itself where it plays all the time, also at an odd tempo', () => {
    const odd = { bpm: 133, beatsPerBar: 4 }
    const frames = Math.ceil((960 / 133) * RATE)
    const tone = Float32Array.from({ length: frames }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 40 * i) / ((960 / 133) * RATE)))
    const [left] = mix(setHeard(createComposition(4), a, 0, 3, true), { a: { channels: [tone], echo: 0, reverb: 0 } }, odd)
    expect(left).toHaveLength(frames)
    expect(left.reduce((most, value, i) => Math.max(most, Math.abs(value - tone[i]!)), 0)).toBeLessThan(0.01)
  })

  it('has the echoes of its end at its start', () => {
    const click = sound(1, (i) => (i === BAR - 1000 ? 0.5 : 0), { echo: 1 })
    const [left] = mix(setHeard(createComposition(2), a, 1, 1, true), { a: click })
    // Three quarters of a beat later.
    expect(left[0.375 * RATE - 1000]).toBeCloseTo(0.5, 2)
  })

  it('plays a sound through its filters, without a seam', () => {
    const wave = (hertz: number) => (i: number) => 0.4 * Math.sin((2 * Math.PI * hertz * i) / RATE)
    const loud = (side: Float32Array) => Math.max(...side.map(Math.abs))
    const all = setHeard(createComposition(2), a, 0, 1, true)
    const heard = (hertz: number, cuts: Partial<Ingredient>) => mix(all, { a: sound(1, wave(hertz), cuts) })[0]
    expect(loud(heard(100, { highCut: 1000 }))).toBeCloseTo(0.4, 2)
    expect(loud(heard(2000, { highCut: 500 }))).toBeLessThan(0.03)
    expect(loud(heard(100, { lowCut: 800 }))).toBeLessThan(0.01)
    // 3 dB less at the frequency itself, also over the seam.
    const [edge] = [heard(500, { highCut: 500 })]
    expect(loud(edge)).toBeCloseTo(0.4 * Math.SQRT1_2, 2)
    expect(biggestStep(edge)).toBeLessThan(0.12)
  })

  it('is turned down where it would be too loud', () => {
    const [left] = mix(setHeard(setHeard(createComposition(1), a, 0, 0, true), { asset: 'b', volume: 1 }, 0, 0, true), {
      a: sound(1, () => 0.9), b: sound(1, (i) => (i < 100 ? 0.9 : 0)),
    })
    expect(left[0]).toBeCloseTo(1)
    expect(left[BAR / 2]).toBeCloseTo(0.5)
  })

  it('needs every sound it plays', () => {
    expect(() => mix(setHeard(createComposition(1), a, 0, 0, true), {})).toThrow(/missing/)
  })
})
