import { expect, it } from 'vitest'
import { validateCue } from '../../src/index.ts'
import { audioFiles, benchCue, defaultPlays, EMPTY_BENCH } from './bench.ts'

it('makes a cue that can be played', () => {
  expect(validateCue(benchCue(EMPTY_BENCH))).toEqual([])
  const stems = ['a', 'b'].map((id, index) => ({ id, name: id, duration: 8 * (index + 1), volume: 1, plays: defaultPlays(index) }))
  const cue = benchCue({ ...EMPTY_BENCH, stems })
  expect(validateCue(cue)).toEqual([])
  expect(cue.states.slice(0, 3).map((state) => state.mix)).toEqual([{ a: 1 }, { b: 1 }, {}])
  const loops = benchCue({ ...EMPTY_BENCH, mode: 'loops', stems: [...stems, { ...stems[0]!, id: 'c', plays: 'never' }] })
  expect(validateCue(loops)).toEqual([])
  expect(loops.sections).toEqual([{ id: 'always', name: 'Always', bars: 4 }, { id: 'area-1', name: 'Area 1', bars: 8 }])
  expect(loops.states.slice(0, 3).map((state) => state.section)).toEqual(['always', 'area-1', undefined])
})

it('takes only audio, in the order of the numbers in the names', () => {
  const files = ['10x.ogg', '2bass.OGG', '1drums.ogg', 'notes.txt'].map((name) => new File([], name))
  expect(audioFiles(files).map(({ name }) => name)).toEqual(['1drums.ogg', '2bass.OGG', '10x.ogg'])
})
