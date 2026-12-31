import { describe, expect, it } from 'vitest'
import { addRule, parseProject, serializeProject, validateCue } from '../../src/index.ts'
import { createComposition, createPattern, setHeard } from '../../src/synth/index.ts'
import { compositionsWith, doubled, withCopy, withoutStem } from './bench.ts'
import { areasFor, audioFiles, benchCue, benchProject, defaultPlays, EMPTY_BENCH, editingBench, projectBench, stemLabel, stemSource, withDurations, type Bench, type Plays } from './bench.ts'

it('makes a cue that can be played', () => {
  expect(validateCue(benchCue(EMPTY_BENCH))).toEqual([])
  const stems = ['a', 'b'].map((id, index) => ({ id, name: id, duration: 8 * (index + 1), volume: 1, plays: defaultPlays(index), echo: 0, reverb: 0 }))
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
    id: `s${i}`, name: 'same', file: `${i}.ogg`, duration: 8 * (i + 1), volume: 0.5, plays, echo: i / 10, reverb: i === 2 ? 1 : 0,
  }))
  const durations = new Map(stems.map(({ id, duration }) => [id, duration]))
  const layers: Bench = { ...EMPTY_BENCH, name: 'Crypt', credits: 'By me\n', bpm: 90, beatsPerBar: 3, bars: 7, quantize: 'loop', fade: 1.25, stems }
  for (const bench of [layers, { ...layers, mode: 'loops' as const, fade: 0.02, echo: { beats: 1, repeat: 0.5 }, reverb: { seconds: 3 } }]) {
    const back = projectBench(parseProject(serializeProject(benchProject(bench))), durations)
    const sorted = [...back.stems].sort((a, b) => (a.id < b.id ? -1 : 1))
    expect({ ...back, stems: sorted }).toEqual(bench)
  }
  const project = benchProject(layers)
  const more = { ...project, cues: [addRule(project.cues[0]!, { on: 'fight', state: 'area-1' })] }
  expect(() => projectBench(more, durations)).toThrow(/can't show/)
})

it('has as many areas as asked for, also where nothing plays', () => {
  const stems = (['always', '12', '2'] as Plays[]).map((plays, i) => ({ id: `s${i}`, name: `${i}.ogg`, duration: 8, volume: 1, plays, echo: 0, reverb: 0 }))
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

it('keeps the notes of loops, and names their files', () => {
  const pattern = createPattern()
  const loop = { id: 'a', name: 'Kit', duration: 8, volume: 1, plays: 'always' as const, echo: 0, reverb: 0, pattern }
  const bench: Bench = { ...EMPTY_BENCH, stems: [loop] }
  const project = parseProject(serializeProject(benchProject(bench, new Map([['a', '.ogg']]))))
  expect(project.assets[0]!.file).toBe('Kit.ogg')
  expect(projectBench(project, new Map([['a', 8]]))).toEqual({ ...bench, name: bench.name })
  expect(withDurations({ ...bench, bpm: 60 }).stems[0]!.duration).toBe(16)
})

it('plays the loop that is edited, with those heard along with it or alone', () => {
  const stems = (['always', '1', '1', '2'] as Plays[]).map((plays, i) => ({ id: `s${i}`, name: 's', duration: 8, volume: 1, plays, echo: 0, reverb: 0 }))
  const places = (mode: Bench['mode'], others: boolean) => editingBench({ ...EMPTY_BENCH, mode, stems }, 's1', others).stems.map(({ plays }) => plays)
  expect(places('layers', true)).toEqual(['always', 'always', '1', '2'])
  expect(places('layers', false)).toEqual(['never', 'always', 'never', 'never'])
  expect(places('loops', true)).toEqual(['never', 'always', 'always', 'never'])
})

it('lets a stem have any name, and still knows its instrument or file', () => {
  const base = { duration: 8, volume: 1, plays: 'always' as const, echo: 0, reverb: 0 }
  const loop = { ...base, id: 'a', name: 'Spooky', pattern: createPattern() }
  const file = { ...base, id: 'b', name: 'Low part', file: 'bass 01.ogg' }
  expect([loop, file].map(stemSource)).toEqual(['Drum kit', 'bass 01.ogg'])
  expect([loop, file, { ...loop, name: ' ' }].map(stemLabel)).toEqual(['Spooky', 'Low part', 'Drum kit'])
  const bench: Bench = { ...EMPTY_BENCH, stems: [loop, file] }
  const project = parseProject(serializeProject(benchProject(bench, new Map([['a', '.ogg']]))))
  expect(project.assets.map((asset) => asset.file)).toEqual(['Spooky.ogg', 'bass 01.ogg'])
  expect(projectBench(project, new Map([['a', 8], ['b', 8]])).stems).toEqual(bench.stems)
})

describe('compositions', () => {
  const base = { duration: 8, volume: 1, echo: 0, reverb: 0 }
  const composition = setHeard(createComposition(8), { stem: 'a', volume: 1 }, 0, 3, true)
  const bench: Bench = {
    ...EMPTY_BENCH,
    stems: [
      { ...base, id: 'a', name: 'a', file: 'a.ogg', plays: 'always' }, { ...base, id: 'b', name: 'b', file: 'b.ogg', plays: 'always' },
      { ...base, id: 'c', name: 'Mix', plays: '1', duration: 16, composition },
    ],
  }

  it('are saved, and as long as their bars', () => {
    const project = parseProject(serializeProject(benchProject(bench, new Map([['c', '.ogg']]))))
    expect(project.assets.map(({ id }) => id)).toEqual(['a', 'b'])
    expect(project.cues[0]!.stems[2]).toEqual({ id: 'c', name: 'Mix', volume: 1, composition })
    expect(projectBench(project, new Map([['a', 8], ['b', 8]]))).toEqual(bench)
    expect(withDurations({ ...bench, bpm: 60 }).stems.map(({ duration }) => duration)).toEqual([8, 8, 32])
    expect(stemSource(bench.stems[2]!)).toBe('Composition')
  })

  it('lose a stem that is removed', () => {
    expect(compositionsWith(bench, 'a').map(({ id }) => id)).toEqual(['c'])
    expect(compositionsWith(bench, 'b')).toEqual([])
    expect(withoutStem(bench, 'a').stems.map((stem) => stem.composition?.tracks)).toEqual([undefined, []])
  })

  it('let a stem of an area wait for it, in both modes', () => {
    const stems = bench.stems.map((stem) => (stem.id === 'a' ? { ...stem, plays: '2' as const } : stem))
    for (const mode of ['layers', 'loops'] as const) {
      const one: Bench = { ...bench, mode, stems }
      const cue = benchCue(one)
      expect(validateCue(cue)).toEqual([])
      expect(cue.stems.find(({ id }) => id === 'c')!.composition!.tracks).toEqual([{ stem: 'a', volume: 1, bars: [0, 1, 2, 3], states: ['area-2'] }])
      const back = projectBench(parseProject(serializeProject(benchProject(one))), new Map([['a', 8], ['b', 8]]))
      expect(new Map(back.stems.map((stem) => [stem.id, stem]))).toEqual(new Map(stems.map((stem) => [stem.id, stem])))
    }
    // On its own screen all of it is heard, and a stem on its own screen isn't bound to the bars of a composition.
    const tracks = (id: string) => benchCue(editingBench({ ...bench, stems }, id, id !== 'c')).stems.find((stem) => stem.id === 'c')!.composition!.tracks
    expect(tracks('c')[0]!.states).toBeUndefined()
    expect(tracks('a')).toEqual([])
  })

  it('tell when two of them would play a stem twice', () => {
    const other = { ...bench.stems[2]!, id: 'd', name: 'Mix 2', plays: '2' as const }
    expect(doubled(bench)).toEqual([])
    const two = { ...bench, stems: [...bench.stems, other] }
    expect(doubled(two).map(({ pair, both }) => [...pair, ...both].map(({ id }) => id))).toEqual([['c', 'd', 'a']])
    expect(doubled({ ...two, mode: 'loops' })).toEqual([])
    expect(doubled({ ...two, stems: [...bench.stems, { ...other, plays: 'never' }] })).toEqual([])
  })
})

it('copies a stem right below it, with a name of its own', () => {
  const base = { duration: 8, volume: 0.5, plays: '1' as const, echo: 0.2, reverb: 0 }
  const bass = { ...base, id: 'bass', name: 'Bass', pattern: createPattern() }
  const hum = { ...base, id: 'hum', name: 'hum.ogg', file: 'hum.ogg' }
  const once = withCopy({ ...EMPTY_BENCH, stems: [bass, hum] }, 'bass', 'bass-2')
  const all = withCopy(withCopy(once, 'bass-2', 'bass-3'), 'hum', 'hum-2')
  expect(all.stems.map(({ name }) => name)).toEqual(['Bass', 'Bass 2', 'Bass 3', 'hum.ogg', 'hum 2'])
  expect(all.stems[1]).toEqual({ ...bass, id: 'bass-2', name: 'Bass 2' })
  // Two stems with one file are saved as two files.
  expect(benchProject(all).assets.map(({ file }) => file).slice(3)).toEqual(['hum.ogg', 'hum-2.ogg'])
})

it('saves the filters of a stem, and only those that take something away', () => {
  const base = { duration: 8, volume: 1, plays: 'always' as const, echo: 0, reverb: 0 }
  const bench: Bench = {
    ...EMPTY_BENCH,
    stems: [{ ...base, id: 'a', name: 'a', file: 'a.ogg', highCut: 700 }, { ...base, id: 'b', name: 'b', file: 'b.ogg', lowCut: 20, highCut: 20_000 }],
  }
  const project = parseProject(serializeProject(benchProject(bench)))
  expect(project.cues[0]!.stems.map(({ lowCut, highCut }) => [lowCut, highCut])).toEqual([[undefined, 700], [undefined, undefined]])
  expect(projectBench(project, new Map([['a', 8], ['b', 8]])).stems[0]).toEqual(bench.stems[0])
})
