import { describe, expect, it } from 'vitest'
import { addRule, DEFAULT_ECHO, DEFAULT_REVERB, parseProject, serializeProject, heardSounds, validateCue } from '../../src/index.ts'
import { createArrangement, createPattern, PRESETS, setHeard } from '../../src/synth/index.ts'
import { listenedBench, withSolo } from './bench.ts'
import { arrangementsWith, assetOf, cuttingBench, cutsFrom, doubled, effectsOf, shareEffects, withLoopBars, withCopy, withCut, withoutStem } from './bench.ts'
import { areasFor, audioFiles, benchCue, benchProject, defaultPlays, EMPTY_BENCH, editingBench, projectBench, stemTree, stemLabel, stemSource, withDurations, type Bench, type BenchStem, type Plays } from './bench.ts'

it('makes a cue that can be played', () => {
  expect(validateCue(benchCue(EMPTY_BENCH))).toEqual([])
  const stems = ['a', 'b'].map((id, index) => ({ id, name: id, duration: 8 * (index + 1), volume: 1, plays: defaultPlays(index), echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB }))
  const cue = benchCue({ ...EMPTY_BENCH, stems })
  expect(validateCue(cue)).toEqual([])
  expect(cue.states.slice(0, 3).map((state) => state.mix)).toEqual([{ a: 1 }, { b: 1 }, {}])
  const loops = benchCue({ ...EMPTY_BENCH, mode: 'loops', stems: [...stems, { ...stems[0]!, id: 'c', plays: 'never' }] })
  expect(validateCue(loops)).toEqual([])
  expect(loops.sections).toEqual([{ id: 'always', name: 'Always', bars: 4 }, { id: 'area-1', name: 'Area 1', bars: 8 }])
  expect(loops.states.slice(0, 3).map((state) => state.section)).toEqual(['always', 'area-1', undefined])
})

it('mutes and solos only what is listened to', () => {
  const stem = (id: string, more: Partial<BenchStem> = {}): BenchStem => ({ id, name: id, duration: 8, volume: 0.5, plays: 'always', echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB, ...more })
  const arrangement = { bars: 4, tracks: ['a', 'b'].map((one) => ({ stem: one, volume: 0.8, bars: [0] })) }
  const bench: Bench = { ...EMPTY_BENCH, stems: [stem('a'), stem('b'), stem('c'), stem('mix', { arrangement })] }
  const heard = (muted: string[], soloed: string[]) => {
    const { stems } = listenedBench(bench, { muted: new Set(muted), soloed: new Set(soloed) })
    return [...stems.map(({ volume }) => volume), ...(stems[3]?.arrangement?.tracks.map(({ volume }) => volume) ?? [])]
  }
  expect(listenedBench(bench, { muted: new Set(), soloed: new Set() })).toBe(bench)
  expect(heard(['a'], [])).toEqual([0, 0.5, 0.5, 0.5, 0, 0.8])
  // For the sake of a stem in it, the arrangement is heard too, without the others.
  expect(heard([], ['a'])).toEqual([0.5, 0, 0, 0.5, 0.8, 0])
  expect(heard(['b'], ['mix'])).toEqual([0, 0, 0, 0.5, 0.8, 0])
  expect(heard(['a'], ['a'])[0]).toBe(0)
  const one = new Set(['a'])
  expect([withSolo(one, 'b', false), withSolo(one, 'a', false), withSolo(one, 'b', true), withSolo(new Set(['a', 'b']), 'b', true)].map((all) => [...all])).toEqual([['b'], [], ['a', 'b'], ['a']])
})

it('comes back from a saved project as it was', () => {
  const stems = (['always', '1', 'never', '3', '1'] as Plays[]).map((plays, i) => ({
    id: `s${i}`, name: 'same', file: `${i}.ogg`, duration: 8 * (i + 1), volume: 0.5, plays, echo: { ...DEFAULT_ECHO, amount: i / 10 }, reverb: i === 2 ? { amount: 1, seconds: 3, size: 2, highCut: 1500 } : DEFAULT_REVERB,
  }))
  const durations = new Map(stems.map(({ id, duration }) => [id, duration]))
  const layers: Bench = { ...EMPTY_BENCH, name: 'Crypt', credits: 'By me\n', bpm: 90, beatsPerBar: 3, bars: 7, quantize: 'loop', fade: 1.25, stems }
  for (const bench of [layers, { ...layers, mode: 'loops' as const, fade: 0.02}]) {
    const back = projectBench(parseProject(serializeProject(benchProject(bench))), durations)
    const sorted = [...back.stems].sort((a, b) => (a.id < b.id ? -1 : 1))
    expect({ ...back, stems: sorted }).toEqual(bench)
  }
  const project = benchProject(layers)
  const more = { ...project, cues: [addRule(project.cues[0]!, { on: 'fight', state: 'area-1' })] }
  expect(() => projectBench(more, durations)).toThrow(/can't show/)
})

it('has as many areas as asked for, also where nothing plays', () => {
  const stems = (['always', '12', '2'] as Plays[]).map((plays, i) => ({ id: `s${i}`, name: `${i}.ogg`, duration: 8, volume: 1, plays, echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB }))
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
  const loop = { id: 'a', name: 'Kit', duration: 8, volume: 1, plays: 'always' as const, echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB, pattern }
  const bench: Bench = { ...EMPTY_BENCH, stems: [loop] }
  const project = parseProject(serializeProject(benchProject(bench, new Map([['a', '.ogg']]))))
  expect(project.assets[0]!.file).toBe('Kit.ogg')
  expect(projectBench(project, new Map([['a', 8]]))).toEqual({ ...bench, name: bench.name })
  expect(withDurations({ ...bench, bpm: 60 }).stems[0]!.duration).toBe(16)
})

it('plays the loop that is edited, with those heard along with it or alone', () => {
  const stems = (['always', '1', '1', '2'] as Plays[]).map((plays, i) => ({ id: `s${i}`, name: 's', duration: 8, volume: 1, plays, echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB }))
  const places = (mode: Bench['mode'], others: boolean) => editingBench({ ...EMPTY_BENCH, mode, stems }, 's1', others).stems.map(({ plays }) => plays)
  expect(places('layers', true)).toEqual(['always', 'always', '1', '2'])
  expect(places('layers', false)).toEqual(['arrangement', 'always', 'arrangement', 'arrangement'])
  expect(places('loops', true)).toEqual(['arrangement', 'always', 'always', 'never'])
})

it('lets a stem have any name, and still knows its instrument or file', () => {
  const base = { duration: 8, volume: 1, plays: 'always' as const, echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB }
  const loop = { ...base, id: 'a', name: 'Spooky', pattern: createPattern() }
  const file = { ...base, id: 'b', name: 'Low part', file: 'bass 01.ogg' }
  expect([loop, file].map(stemSource)).toEqual(['Drum kit', 'bass 01.ogg'])
  expect([loop, file, { ...loop, name: ' ' }].map(stemLabel)).toEqual(['Spooky', 'Low part', 'Drum kit'])
  const bench: Bench = { ...EMPTY_BENCH, stems: [loop, file] }
  const project = parseProject(serializeProject(benchProject(bench, new Map([['a', '.ogg']]))))
  expect(project.assets.map((asset) => asset.file)).toEqual(['Spooky.ogg', 'bass 01.ogg'])
  expect(projectBench(project, new Map([['a', 8], ['b', 8]])).stems).toEqual(bench.stems)
})

describe('arrangements', () => {
  const base = { duration: 8, volume: 1, echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB }
  const arrangement = setHeard(createArrangement(8), { stem: 'a', volume: 1 }, 0, 3, true)
  const bench: Bench = {
    ...EMPTY_BENCH,
    stems: [
      { ...base, id: 'a', name: 'a', file: 'a.ogg', plays: 'always' }, { ...base, id: 'b', name: 'b', file: 'b.ogg', plays: 'always' },
      { ...base, id: 'c', name: 'Mix', plays: '1', duration: 16, arrangement },
    ],
  }

  it('are saved, and as long as their bars', () => {
    const project = parseProject(serializeProject(benchProject(bench, new Map([['c', '.ogg']]))))
    expect(project.assets.map(({ id }) => id)).toEqual(['a', 'b'])
    expect(project.cues[0]!.stems[2]).toEqual({ id: 'c', name: 'Mix', volume: 1, arrangement })
    expect(projectBench(project, new Map([['a', 8], ['b', 8]]))).toEqual(bench)
    expect(withDurations({ ...bench, bpm: 60 }).stems.map(({ duration }) => duration)).toEqual([8, 8, 32])
    expect(stemSource(bench.stems[2]!)).toBe('Arrangement')
  })

  it('lose a stem that is removed', () => {
    expect(arrangementsWith(bench, 'a').map(({ id }) => id)).toEqual(['c'])
    expect(arrangementsWith(bench, 'b')).toEqual([])
    expect(withoutStem(bench, 'a').stems.map((stem) => stem.arrangement?.tracks)).toEqual([undefined, []])
  })

  it('let a stem of an area wait for it, in both modes', () => {
    const stems = bench.stems.map((stem) => (stem.id === 'a' ? { ...stem, plays: '2' as const } : stem))
    for (const mode of ['layers', 'loops'] as const) {
      const one: Bench = { ...bench, mode, stems }
      const cue = benchCue(one)
      expect(validateCue(cue)).toEqual([])
      expect(cue.stems.find(({ id }) => id === 'c')!.arrangement!.tracks).toEqual([{ stem: 'a', volume: 1, bars: [0, 1, 2, 3], states: ['area-2'] }])
      const back = projectBench(parseProject(serializeProject(benchProject(one))), new Map([['a', 8], ['b', 8]]))
      expect(new Map(back.stems.map((stem) => [stem.id, stem]))).toEqual(new Map(stems.map((stem) => [stem.id, stem])))
    }
    // On its own screen all of it is heard, and a stem on its own screen isn't bound to the bars of an arrangement.
    const tracks = (id: string) => benchCue(editingBench({ ...bench, stems }, id, id !== 'c')).stems.find((stem) => stem.id === 'c')!.arrangement!.tracks
    expect(tracks('c')[0]!.states).toBeUndefined()
    expect(tracks('a')).toEqual([])
  })

  it('share a stem that plays whenever one of them does, and one that never plays is silent in them too', () => {
    const song = (id: string, plays: Plays) => ({ ...base, id, name: id, duration: 16, plays, arrangement: setHeard(arrangement, { stem: 'b', volume: 1 }, 0, 7, true) })
    const heard = (mode: Bench['mode'], plays: Plays, ...areas: string[]) => {
      const stems = [{ ...bench.stems[0]!, plays }, { ...bench.stems[1]!, plays: 'arrangement' as const }, song('one', '1'), song('five', '5')]
      const all: Bench = { ...bench, mode, areas: 5, stems }
      const project = parseProject(serializeProject(benchProject(all)))
      const back = projectBench(project, new Map([['a', 8], ['b', 8]]))
      expect(new Map(back.stems.map((stem) => [stem.id, stem]))).toEqual(new Map(stems.map((stem) => [stem.id, stem])))
      return heardSounds(project.cues[0]!, areas.map((area) => ['enter', area] as const)).map(({ stem }) => stem)
    }
    for (const mode of ['layers', 'loops'] as const) {
      expect([heard(mode, 'arrangement'), heard(mode, 'arrangement', '1'), heard(mode, 'arrangement', '5')]).toEqual([[], ['a', 'b'], ['a', 'b']])
      expect([heard(mode, 'never', '1'), heard(mode, 'never', '5')]).toEqual([['b'], ['b']])
    }
    // Locked to its area, also in the arrangement of another.
    expect(heard('layers', '1', '5')).toEqual(['b'])
  })

  it('leave out a stem while its area is on, which by itself plays only where no arrangement has it', () => {
    const song = { ...base, id: 'one', name: 'one', duration: 16, plays: '2' as const, arrangement: setHeard(setHeard(arrangement, { stem: 'a', volume: 1 }, 0, 7, true), { stem: 'b', volume: 1 }, 0, 7, true) }
    for (const mode of ['layers', 'loops'] as const) {
      const heard = (stems: BenchStem[], ...areas: string[]) => {
        const project = parseProject(serializeProject(benchProject({ ...bench, mode, stems })))
        const back = projectBench(project, new Map([['a', 8], ['b', 8]]))
        expect(new Map(back.stems.map((stem) => [stem.id, stem]))).toEqual(new Map(stems.map((stem) => [stem.id, stem])))
        return heardSounds(project.cues[0]!, areas.map((area) => ['enter', area] as const)).map(({ stem }) => stem).sort()
      }
      const [a, b] = [{ ...bench.stems[0]!, plays: 'not-1' as const }, { ...bench.stems[1]!, plays: 'arrangement' as const }]
      const inside = [a, b, song]
      expect([heard(inside), heard(inside, '1'), heard(inside, '2'), heard(inside, '1', '2')]).toEqual([[], [], ['a', 'b'], ['b']])
      const loose = [a, { ...b, plays: '2' as const }]
      expect([heard(loose), heard(loose, '1'), heard(loose, '2'), heard(loose, '1', '2')]).toEqual([['a'], [], ['a', 'b'], ['b']])
      const whole = [{ ...a, plays: 'arrangement' as const }, b, { ...song, plays: 'not-1' as const }]
      expect([heard(whole), heard(whole, '1'), heard(whole, '2')]).toEqual([['a', 'b'], [], ['a', 'b']])
    }
    expect(areasFor([{ plays: 'not-6' }], 4)).toBe(6)
  })

  it('open as before from a project that was saved when "never" still meant only in arrangements', () => {
    const stems = [{ ...bench.stems[0]!, plays: 'arrangement' as const }, ...bench.stems.slice(1)]
    const cue = benchCue({ ...bench, stems })
    expect(cue.states[0]!.mix).toEqual({ b: 1 })
    expect(cue.stems.find(({ id }) => id === 'c')!.arrangement!.tracks[0]).not.toHaveProperty('states')
  })

  it('have their stems listed in them, in each, and the others by themselves', () => {
    const tree = (all: Bench) => stemTree(all).map(({ stem, inside }) => [stem.id, ...inside.map(({ id }) => id)])
    expect(tree(bench)).toEqual([['b'], ['c', 'a']])
    expect(tree({ ...bench, stems: [...bench.stems, { ...bench.stems[2]!, id: 'd' }] })).toEqual([['b'], ['c', 'a'], ['d', 'a']])
    expect(tree(withoutStem(bench, 'c'))).toEqual([['a'], ['b']])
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
  const base = { duration: 8, volume: 0.5, plays: '1' as const, echo: { ...DEFAULT_ECHO, amount: 0.2 }, reverb: DEFAULT_REVERB }
  const bass = { ...base, id: 'bass', name: 'Bass', pattern: createPattern() }
  const hum = { ...base, id: 'hum', name: 'hum.ogg', file: 'hum.ogg' }
  const once = withCopy({ ...EMPTY_BENCH, stems: [bass, hum] }, 'bass', 'bass-2')
  const all = withCopy(withCopy(once, 'bass-2', 'bass-3'), 'hum', 'hum-2')
  expect(all.stems.map(({ name }) => name)).toEqual(['Bass', 'Bass 2', 'Bass 3', 'hum.ogg', 'hum 2'])
  expect(all.stems[1]).toEqual({ ...bass, id: 'bass-2', name: 'Bass 2' })
  // The audio of both is one file.
  expect(benchProject(all).assets.map(({ file }) => file).slice(3)).toEqual(['hum.ogg'])
})

it('saves the filters of a stem, and only those that take something away', () => {
  const base = { duration: 8, volume: 1, plays: 'always' as const, echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB }
  const bench: Bench = {
    ...EMPTY_BENCH,
    stems: [{ ...base, id: 'a', name: 'a', file: 'a.ogg', highCut: 700 }, { ...base, id: 'b', name: 'b', file: 'b.ogg', lowCut: 20, highCut: 20_000 }],
  }
  const project = parseProject(serializeProject(benchProject(bench)))
  expect(project.cues[0]!.stems.map(({ lowCut, highCut }) => [lowCut, highCut])).toEqual([[undefined, 700], [undefined, undefined]])
  expect(projectBench(project, new Map([['a', 8], ['b', 8]])).stems[0]).toEqual(bench.stems[0])
})

it('gives every stem the same echo and room, but not the same amount', () => {
  const base = { duration: 8, volume: 1, plays: 'always' as const, reverb: DEFAULT_REVERB }
  const file = { ...base, id: 'a', name: 'a', echo: { amount: 0.5, beats: 0.25, repeat: 0.7 } }
  const loop = { ...base, id: 'b', name: 'b', echo: DEFAULT_ECHO, pattern: createPattern(PRESETS.find(({ id }) => id === 'pad'), {}) }
  const [, other] = shareEffects({ ...EMPTY_BENCH, stems: [file, loop] }, 'a').stems
  expect(effectsOf(other!)).toEqual({ echo: { amount: 0, beats: 0.25, repeat: 0.7 }, reverb: { ...DEFAULT_REVERB, amount: 0.55 } })
  // A loop has them in its own sound, and only there.
  expect(other!.echo).toBe(DEFAULT_ECHO)
})

it('keeps where the loop of a file ends, and of a loop made here always says so', () => {
  const base = { duration: 13, volume: 1, plays: 'always' as const, echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB }
  const bench = withLoopBars({ ...EMPTY_BENCH, stems: [{ ...base, id: 'a', name: 'a', file: 'a.ogg' }, { ...base, id: 'b', name: 'b', pattern: createPattern(undefined, { bars: 2 }) }] }, 'a', 4)
  const project = benchProject(bench)
  expect(project.cues[0]!.stems.map(({ bars }) => bars)).toEqual([4, 2])
  expect(projectBench(project, new Map([['a', 13], ['b', 5]])).stems.map(({ bars }) => bars)).toEqual([4, undefined])
  expect(benchProject(withLoopBars(bench, 'a', undefined)).cues[0]!.stems[0]).not.toHaveProperty('bars')
})

describe('loops that are cut out of a file', () => {
  const song: BenchStem = { id: 'song', name: 'My song', file: 'song.ogg', duration: 100, volume: 1, plays: 'always', echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB }
  const one = withCut({ ...EMPTY_BENCH, stems: [song, { ...song, id: 'other', file: 'other.ogg', name: 'other' }] }, 'song', { id: 'a', from: 10.5, bars: 2 })
  const two = withCut(one, 'song', { id: 'b', from: 4, bars: 8 })

  it('share its audio, and wait for an arrangement', () => {
    expect(two.stems.map(({ id, name, plays }) => [id, name, plays])).toEqual([
      ['song', 'My song', 'never'], ['a', 'song loop 1', 'arrangement'], ['b', 'song loop 2', 'arrangement'], ['other', 'other', 'always'],
    ])
    expect(two.stems.map(({ duration }) => duration)).toEqual([100, 4, 16, 100])
    expect(two.bars).toBe(8)
    expect(cutsFrom(two, 'song').map(({ id }) => id)).toEqual(['b', 'a'])
  })
  it('are saved with the file once, also when that is no stem any more', () => {
    for (const bench of [two, withoutStem(two, 'song')]) {
      const project = parseProject(serializeProject(benchProject(bench)))
      expect(project.assets).toEqual([{ id: 'song', file: 'song.ogg' }, { id: 'other', file: 'other.ogg' }])
      expect(projectBench(project, new Map([['song', 100], ['other', 100]]))).toEqual(bench)
    }
  })
  it('leave a file alone that an arrangement plays', () => {
    const arrangement = setHeard(createArrangement(4), { stem: 'song', volume: 1 }, 0, 0, true)
    const bench = { ...EMPTY_BENCH, stems: [song, { ...song, id: 'mix', name: 'Mix', arrangement }] }
    expect(withCut(bench, 'song', { id: 'a', from: 0, bars: 1 }).stems[0]!.plays).toBe('always')
  })
  it('can be copied, and keep their part of the file', () => {
    expect(withCopy(two, 'a', 'c').stems[2]).toMatchObject({ id: 'c', name: 'song loop 3', asset: 'song', from: 10.5, bars: 2 })
    expect(assetOf(song)).toBe('song')
  })
  it('are made while only the file is heard', () => {
    const cue = benchCue(cuttingBench(two, 'song', 0.25, 50))
    expect(validateCue(cue)).toEqual([])
    expect(cue.bars).toBe(50)
    expect(heardSounds(cue)).toEqual([expect.objectContaining({ assetId: 'song', volume: 1 })])
  })
})
