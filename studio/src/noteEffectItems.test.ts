import { expect, it } from 'vitest'
import { NOTE_EFFECT_KINDS, NOTE_EFFECTS } from '../../src/synth/index.ts'
import { effectFromSlider, effectToSlider } from './noteEffectItems.ts'

it('the slider of every effect reaches both ends, and stays where it is put', () => {
  for (const kind of NOTE_EFFECT_KINDS) {
    const { min, max, start } = NOTE_EFFECTS[kind]
    expect([effectFromSlider(kind, 0, 0), effectFromSlider(kind, 1, 0)]).toEqual([min, max])
    expect(effectFromSlider(kind, effectToSlider(kind, start, 0), 0)).toBeCloseTo(start, 2)
  }
})

it('a hit always repeats at least once', () => {
  expect(effectFromSlider('retrigger', 0, 8)).toBe(12)
  expect(effectFromSlider('retrigger', effectToSlider('retrigger', 4, 8), 8)).toBe(12)
})
