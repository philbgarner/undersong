import { describe, expect, it } from 'vitest'
import { DEFAULT_REVERB } from '../effects/effects.ts'
import { barGate, concerns, heardSounds, playedStems, resolvePlayed, ringBars } from './arrangement.ts'
import { direct, NO_DIRECTION } from './director.ts'
import { addRule, addSection, addState, addStem, chooseStems, createCue, removeState, removeStem, updateStem } from './ops.ts'
import { parseProject, serializeProject } from './project.ts'
import type { Cue } from './types.ts'
import { validateCue } from './validate.ts'

/** A piece with rain that waits for area 1, a pad that doesn't, and a whistle that is in no bar. */
function tide(rain: number | null = 1, tide = 1): Cue {
  let cue = createCue({ bars: 4 })
  for (const name of ['rain', 'pad', 'whistle']) cue = addStem(cue, { name, assetId: name, volume: 0.9, reverb: { ...DEFAULT_REVERB, amount: 0.7 } })
  cue = addStem(cue, {
    name: 'tide', volume: 0.5, reverb: { ...DEFAULT_REVERB, amount: 0.5 }, lowCut: 100,
    arrangement: {
      bars: 4,
      tracks: [
        { stem: 'rain', volume: 0.8, bars: [0, 1, 2, 3], states: ['outside'] }, { stem: 'pad', volume: 0.4, bars: [1, 2] }, { stem: 'whistle', volume: 1, bars: [] },
      ],
    },
  })
  cue = { ...addState(cue, { name: 'always', mix: tide ? { tide } : {} }), initial: 'always' }
  cue = addState(cue, { name: 'outside', mix: rain === null ? {} : { rain } })
  return addRule(cue, { on: 'enter', off: 'leave', target: '1', state: 'outside' })
}
const volumes = (cue: Cue, isOutside: boolean) => {
  const direction = isOutside ? direct(cue, NO_DIRECTION, 'enter', '1').direction : NO_DIRECTION
  return Object.fromEntries([...resolvePlayed(cue, playedStems(cue), direction)].map(([id, volume]) => [id.replace('\n', '/'), volume]))
}

describe('an arrangement', () => {
  it('has a voice for each of its tracks, with the effects of both', () => {
    const tracks = playedStems(tide()).filter(({ track }) => track)
    expect(tracks.map(({ assetId, volume, reverbs, lowCut }) => [assetId, volume, reverbs.map(({ amount }) => amount), lowCut])).toEqual([['rain', 0.4, [1], 100], ['pad', 0.2, [1], 100]])
    // Another room is a second one.
    const hall = updateStem(tide(), 'tide', { reverb: { ...DEFAULT_REVERB, amount: 0.5, seconds: 5 } })
    expect(playedStems(hall).filter(({ track }) => track)[0]!.reverbs.map(({ amount, seconds }) => [amount, seconds])).toEqual([[0.7, 2], [0.5, 5]])
  })

  it('lets a track wait for its state, and never plays a stem twice', () => {
    expect(volumes(tide(), false)).toEqual({ rain: 0, pad: 0, whistle: 0, 'tide/rain': 0, 'tide/pad': 1 })
    expect(volumes(tide(), true)).toEqual({ rain: 0, pad: 0, whistle: 0, 'tide/rain': 1, 'tide/pad': 1 })
    // Without the arrangement the stem plays by itself.
    expect(volumes(tide(1, 0), true)).toEqual({ rain: 1, pad: 0, whistle: 0, 'tide/rain': 0, 'tide/pad': 0 })
  })

  it('silences a track in a state that it leaves out, whatever else is on', () => {
    const base = tide()
    const cue: Cue = { ...base, stems: base.stems.map((stem) => (stem.arrangement ? { ...stem, arrangement: { ...stem.arrangement, tracks: stem.arrangement.tracks.map((track) => (track.stem === 'pad' ? { ...track, except: ['outside'] } : track)) } } : stem)) }
    expect([volumes(cue, false)['tide/pad'], volumes(cue, true)['tide/pad']]).toEqual([1, 0])
    expect(playedStems(cue).filter((one) => concerns(cue, cue.rules[0]!, one)).map(({ track }) => track?.stem ?? null)).toContain('pad')
    expect(parseProject(serializeProject({ assets: ['rain', 'pad', 'whistle'].map((id) => ({ id, file: `${id}.ogg` })), cues: [cue] })).cues).toEqual([cue])
    expect(validateCue({ ...cue, states: cue.states.filter(({ id }) => id !== 'outside'), rules: [] }).length).toBeGreaterThan(1)
    const without = removeState(cue, 'outside')
    expect(validateCue(without)).toEqual([])
    expect(volumes(without, false)['tide/pad']).toBe(1)
  })

  it('knows which rules are about a track', () => {
    const cue = tide(null)
    const about = playedStems(cue).filter((one) => concerns(cue, cue.rules[0]!, one)).map(({ track }) => track?.stem)
    expect(about).toEqual(['rain'])
  })

  it('is saved, and refused with what it can\'t play', () => {
    const cue = tide()
    const project = { assets: ['rain', 'pad', 'whistle'].map((id) => ({ id, file: `${id}.ogg` })), cues: [cue] }
    expect(parseProject(serializeProject(project)).cues).toEqual([cue])
    const withTracks = (tracks: object[]) => ({ ...cue, stems: [...cue.stems, { id: 'x', name: 'x', volume: 1, arrangement: { bars: 2, tracks } }] }) as Cue
    expect(validateCue(withTracks([{ stem: 'tide', volume: 1, bars: [0] }]))).toHaveLength(1)
    expect(validateCue(withTracks([{ stem: 'pad', volume: 1, bars: [2], states: ['gone'] }]))).toHaveLength(2)
    expect(validateCue({ ...cue, stems: [...cue.stems, { id: 'x', name: 'x', volume: 1 }] })).toHaveLength(1)
  })

  it('loses what is taken out of the cue', () => {
    const tracksOf = (cue: Cue) => cue.stems.at(-1)!.arrangement!.tracks
    expect(tracksOf(removeStem(tide(), 'pad')).map(({ stem }) => stem)).toEqual(['rain', 'whistle'])
    const without = removeState(tide(), 'outside')
    expect(validateCue(without)).toEqual([])
    expect(volumes(without, false)['tide/rain']).toBe(0)
  })
})

it('opens and closes a track just before the bar line', () => {
  const RATE = 1000
  const gate = (from?: number, seconds?: number) => barGate({ bars: [1], of: 3 }, 2, RATE, from, seconds)
  const whole = gate()
  expect(whole).toHaveLength(6000)
  expect([0, 1990, 2000, 3000, 3990, 4000, 5999].map((i) => whole[i])).toEqual([0, 0, 1, 1, 1, 0, 0])
  expect(whole[1998]).toBeCloseTo(0.6)
  expect(whole[3998]).toBeCloseTo(0.4)
  // From the middle of bar 2 to the middle of bar 3, and around again.
  const part = gate(3, 2)
  expect([0, 500, 1000, 1990].map((i) => part[i])).toEqual([1, 1, 0, 0])
  expect(part[1999]).toBeCloseTo(0.8)
})

it('rings on into a round only when the end of the loop was heard just before', () => {
  // A loop of 2 bars in an arrangement of 6.
  expect(ringBars([0, 1, 2, 3], 6, 2)).toEqual([2, 3, 4, 5])
  expect(ringBars([0, 2, 5], 6, 2)).toEqual([0, 1])
  expect(ringBars([0, 1, 2, 3], 4, 4)).toEqual([0, 1, 2, 3])
  // One that doesn't fit is cut off before its end.
  expect(ringBars([0, 1, 2, 3], 4, 3)).toEqual([3])
  expect(ringBars([0, 1], 2, 4)).toEqual([])
})

describe('choosing stems', () => {
  const heard = (cue: Cue, ...areas: string[]) => heardSounds(cue, areas.map((area) => ['enter', area] as const)).map(({ stem, bars }) => (bars ? `(${stem})` : stem))

  it('plays only those, and they still wait for their area', () => {
    const mix = chooseStems(tide(), ['tide'])
    expect(validateCue(mix)).toEqual([])
    expect([heard(mix), heard(mix, '1')]).toEqual([['(pad)'], ['(rain)', '(pad)']])
    const alone = chooseStems(tide(), ['rain', 'whistle'])
    expect(alone.stems.map(({ id }) => id)).toEqual(['rain', 'whistle'])
    // Nothing starts the whistle, so it plays from the beginning.
    expect([heard(alone), heard(alone, '1')]).toEqual([['whistle'], ['rain', 'whistle']])
    expect(heardSounds(tide(), [['enter', '1']])[0]).toEqual({ stem: 'rain', assetId: 'rain', volume: 0.4, bars: [0, 1, 2, 3], of: 4 })
  })

  it('leaves the cue alone without any', () => {
    const cue = tide()
    expect([chooseStems(cue, []), chooseStems(cue, ['gone'])]).toEqual([cue, cue])
  })

  it('works on whole loops: an area whose loop is left out changes nothing', () => {
    let cue = createCue()
    for (const id of ['base', 'one', 'spare']) {
      cue = addSection(cue, { id, name: id, bars: 2 })
      cue = addStem(cue, { name: id, assetId: id, section: id })
      if (id !== 'spare') cue = addState(cue, { name: id, section: id })
    }
    cue = addRule({ ...cue, initial: 'base' }, { on: 'enter', off: 'leave', target: '1', state: 'one' })
    const only = (...stems: string[]) => {
      const next = chooseStems(cue, stems)
      expect(validateCue(next)).toEqual([])
      return [heard(next), heard(next, '1')]
    }
    expect(only('base')).toEqual([['base'], ['base']])
    expect(only('one')).toEqual([[], ['one']])
    expect(only('base', 'spare')).toEqual([['base', 'spare'], ['base', 'spare']])
    expect(heard(chooseStems({ ...cue, initial: undefined } as unknown as Cue, ['spare']))).toEqual(['spare'])
  })
})
