import { expect, it } from 'vitest'
import { addRule, parseProject, serializeProject, validateCue } from '../../src/index.ts'
import { areasFor, audioFiles, benchCue, benchProject, defaultPlays, EMPTY_BENCH, projectBench, type Bench, type Plays } from './bench.ts'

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

it('comes back from a saved project as it was', () => {
  const stems = (['always', '1', 'never', '3', '1'] as Plays[]).map((plays, i) => ({
    id: `s${i}`, name: 'same.ogg', duration: 8 * (i + 1), volume: 0.5, plays,
  }))
  const durations = new Map(stems.map(({ id, duration }) => [id, duration]))
  const layers: Bench = { ...EMPTY_BENCH, name: 'Crypt', credits: 'By me\n', bpm: 90, beatsPerBar: 3, bars: 7, quantize: 'loop', fade: 1.25, stems }
  for (const bench of [layers, { ...layers, mode: 'loops' as const, fade: 0.02 }]) {
    const back = projectBench(parseProject(serializeProject(benchProject(bench))), durations)
    const sorted = [...back.stems].sort((a, b) => (a.id < b.id ? -1 : 1))
    expect({ ...back, stems: sorted }).toEqual(bench)
  }
  const project = benchProject(layers)
  const more = { ...project, cues: [addRule(project.cues[0]!, { on: 'fight', state: 'area-1' })] }
  expect(() => projectBench(more, durations)).toThrow(/can't show/)
})

it('has as many areas as asked for, also where nothing plays', () => {
  const stems = (['always', '12', '2'] as Plays[]).map((plays, i) => ({ id: `s${i}`, name: `${i}.ogg`, duration: 8, volume: 1, plays }))
  expect([areasFor(stems, 4), areasFor(stems, 15), areasFor([], 0)]).toEqual([12, 15, 0])
  for (const mode of ['layers', 'loops'] as const) {
    for (const areas of [12, 15]) {
      const bench: Bench = { ...EMPTY_BENCH, mode, areas, stems }
      const project = parseProject(serializeProject(benchProject(bench)))
      expect(project.cues[0]!.rules.map((rule) => rule.target)).toEqual(Array.from({ length: areas }, (_, i) => String(i + 1)))
      const back = projectBench(project, new Map(stems.map(({ id, duration }) => [id, duration])))
      expect(back.areas).toBe(areas)
      expect(back.stems.find((stem) => stem.id === 's1')!.plays).toBe('12')
    }
  }
  expect(defaultPlays(9)).toBe('9')
})

it('takes only audio, in the order of the numbers in the names', () => {
  const files = ['10x.ogg', '2bass.OGG', '1drums.ogg', 'notes.txt'].map((name) => new File([], name))
  expect(audioFiles(files).map(({ name }) => name)).toEqual(['1drums.ogg', '2bass.OGG', '10x.ogg'])
})
