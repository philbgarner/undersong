import { describe, expect, it } from 'vitest'
import { activeStates, direct, NO_DIRECTION, pruneDirection, resolveMix, resolveSection, type Direction } from './director.ts'
import { addRule, addSection, addState, addStem, createCue, removeSection, removeState, removeStem, setStateVolume, uniqueId, updateRule, updateStem } from './ops.ts'
import { validateCue } from './validate.ts'

let cue = createCue()
for (const name of ['a', 'b']) cue = addStem(cue, { name, assetId: name })
cue = { ...addState(cue, { name: 'base', mix: { a: 1 } }), initial: 'base' }
cue = addState(cue, { name: 'cave', mix: { a: 0.2, b: 1 } })
cue = addState(cue, { name: 'fight', mix: { a: 0.5 } })
cue = addRule(cue, { on: 'enter', off: 'leave', state: 'cave' })
cue = addRule(cue, { on: 'fight', off: 'peace', state: 'fight', priority: 1 })
cue = addRule(cue, { on: 'dawn', state: 'cave' })

const after = (...events: [string, string?][]) =>
  events.reduce<Direction>((direction, [event, id]) => direct(cue, direction, event, id).direction, NO_DIRECTION)
const mix = (direction: Direction) => Object.fromEntries(resolveMix(cue, direction))

describe('direction', () => {
  it('starts in the first state, with the rest silent', () => {
    expect(mix(NO_DIRECTION)).toEqual({ a: 1, b: 0 })
  })
  it('the highest priority decides, and leaves what it does not mention to the next', () => {
    expect(mix(after(['fight'], ['enter', 'x']))).toEqual({ a: 0.5, b: 1 })
  })
  it('a rule for every id holds until all have ended', () => {
    const both = after(['enter', 'x'], ['enter', 'x'], ['enter', 'y'], ['leave', 'x'])
    expect(mix(both)).toEqual({ a: 0.2, b: 1 })
    expect(mix(direct(cue, both, 'leave', 'y').direction)).toEqual({ a: 1, b: 0 })
  })
  it('an end without a start does nothing', () => {
    expect(direct(cue, NO_DIRECTION, 'leave', 'x').rules).toEqual([])
  })
  it('a rule without an end stays, below the held ones', () => {
    expect(activeStates(cue, after(['dawn'], ['fight'])).map(({ id }) => id)).toEqual(['fight', 'cave', 'base'])
  })
  it('forgets rules that are gone or no longer fit', () => {
    const direction = after(['enter', 'x'], ['dawn'])
    expect(pruneDirection(cue, direction)).toEqual(direction)
    expect(pruneDirection(removeState(cue, 'cave'), direction)).toEqual(NO_DIRECTION)
    expect(pruneDirection(updateRule(cue, 'enter', { off: undefined }), direction).held).toEqual([])
  })
})

describe('editing', () => {
  it('makes ids that are free', () => {
    expect(uniqueId('1drums.ogg', ['1drums-ogg'])).toBe('1drums-ogg-2')
    expect(uniqueId('♪', [])).toBe('item')
  })
  it('removing leaves nothing that points nowhere', () => {
    expect(validateCue(cue)).toEqual([])
    expect(validateCue(removeStem(cue, 'a'))).toEqual([])
    expect(validateCue(removeState(cue, 'base'))).toEqual([])
    expect(validateCue(removeState(cue, 'cave'))).toEqual([])
  })
  it('sets and clears a volume in a state', () => {
    expect(setStateVolume(cue, 'fight', 'b', 0.3).states[2]!.mix).toEqual({ a: 0.5, b: 0.3 })
    expect(setStateVolume(cue, 'fight', 'a', undefined).states[2]!.mix).toEqual({})
  })
  it('refuses what is not there', () => {
    expect(() => updateStem(cue, 'z', { volume: 1 })).toThrow()
  })
})

it('names what is wrong', () => {
  const bad = { ...cue, bpm: NaN, bars: 1.5, initial: 'gone', rules: [{ ...cue.rules[0]!, off: 'enter', fade: -1 }] }
  expect(validateCue(bad)).toHaveLength(5)
})

it('sections: the first active state that names one decides, and its stems are heard unless a state says otherwise', () => {
  let with2 = addSection(addSection(cue, { name: 'x', bars: 4 }), { name: 'y', bars: 4 })
  with2 = addStem(with2, { name: 'c', assetId: 'c', section: 'y' })
  with2 = addState(with2, { name: 'day', section: 'y' })
  with2 = addRule(with2, { on: 'day', state: 'day' })
  expect(validateCue(with2)).toEqual([])
  const day = direct(with2, NO_DIRECTION, 'day').direction
  expect([resolveSection(with2, NO_DIRECTION), resolveSection(with2, day)]).toEqual([null, 'y'])
  expect(resolveMix(with2, day).get('c')).toBe(1)
  const without = removeSection(with2, 'y')
  expect(validateCue(without)).toEqual([])
  expect(without.stems.map(({ id }) => id)).toEqual(['a', 'b'])
})

it('checks the effects', () => {
  const stems = cue.stems.map((stem) => ({ ...stem, echo: { amount: 1.5, beats: 0, repeat: 1 }, reverb: { amount: -1, seconds: NaN, size: 9, highCut: 0 }, lowCut: 5, highCut: 30_000 }))
  expect(validateCue({ ...cue, stems })).toHaveLength(9 * stems.length)
  expect(validateCue({ ...cue, stems: cue.stems.map((stem) => ({ ...stem, bars: 1.5 })) })).toHaveLength(cue.stems.length)
})
