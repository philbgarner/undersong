import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_ECHO, DEFAULT_REVERB, echoRepeats } from '../effects/effects.ts'
import { addRule, addSection, addState, addStem, createCue, removeSection, updateStem } from '../model/ops.ts'
import type { Cue } from '../model/types.ts'
import { FakeContext } from '../testing/fakeContext.ts'
import { createEngine, type Engine } from './engine.ts'

/** 120 BPM, 4/4, 4 bars: a beat is 0.5 s, a bar 2 s and the loop 8 s. The music starts at 0.1 s. */
function areas(): Cue {
  let cue = createCue()
  for (const name of ['drums', 'bass', 'flute']) cue = addStem(cue, { name, assetId: `${name}.ogg` })
  cue = { ...addState(cue, { name: 'base', mix: { drums: 1 } }), initial: 'base' }
  cue = addState(cue, { name: 'one', mix: { bass: 1 } })
  cue = addState(cue, { name: 'two', mix: { flute: 1 } })
  cue = addRule(cue, { on: 'enter', off: 'leave', target: '1', state: 'one' })
  return addRule(cue, { on: 'enter', off: 'leave', target: '2', state: 'two' })
}

const echo = (amount: number) => ({ ...DEFAULT_ECHO, amount })
const reverb = (amount: number) => ({ ...DEFAULT_REVERB, amount })

let context: FakeContext
let engine: Engine
const stem = (id: string) => engine.snapshot().stems.get(id)!
const at = (time: number) => void (context.currentTime = time)

beforeEach(async () => {
  context = new FakeContext()
  engine = createEngine({ context: context as unknown as BaseAudioContext })
  engine.setCue(areas())
  for (const name of ['drums', 'bass', 'flute']) await engine.setAudio(`${name}.ogg`, new ArrayBuffer(8000))
})

describe('playing', () => {
  it('starts every stem at the same time, looping over whole bars', () => {
    engine.start()
    expect(context.sources.map((s) => [s.started, s.loop, s.loopEnd])).toEqual(
      Array(3).fill([{ when: 0.1, offset: 0 }, true, 8]),
    )
    expect([stem('drums').value, stem('bass').value]).toEqual([1, 0])
  })

  it('pads audio that is a little short, so its loop keeps its length', async () => {
    await engine.setAudio('bass.ogg', new ArrayBuffer(7990))
    engine.start()
    expect(context.sources[1]).toMatchObject({ loopEnd: 8, buffer: { length: 8000 } })
  })

  it('joins late audio in at the right place', async () => {
    engine.removeAudio('bass.ogg')
    engine.start()
    at(11)
    await engine.setAudio('bass.ogg', new ArrayBuffer(8000))
    const late = context.sources[2]!.started!
    expect((late.when - 0.1) % 8).toBeCloseTo(late.offset, 6)
  })

  it('starts again on a new BPM, but not on a new volume', () => {
    engine.start()
    at(3)
    engine.setCue(updateStem(areas(), 'drums', { volume: 0.5 }))
    expect(context.sources).toHaveLength(3)
    engine.setCue({ ...areas(), bpm: 60 })
    expect(context.sources).toHaveLength(6)
    expect(context.sources[0]!.stopped).not.toBeNull()
  })

  it('stops everything', () => {
    engine.start()
    engine.stop()
    expect(context.sources.every((s) => s.stopped !== null)).toBe(true)
    expect(engine.snapshot().position).toBeNull()
  })
})

describe('events', () => {
  it('changes a stem on the next bar', () => {
    engine.start()
    at(3)
    expect(engine.send('enter', '1')).toEqual({ stems: [{ stem: 'bass', to: 1, at: 4.1 }], section: null })
    at(4)
    expect(stem('bass')).toMatchObject({ value: 0, target: 1, pending: { at: 4.1 } })
    at(4.35)
    expect(stem('bass').value).toBeCloseTo(0.5)
    at(5)
    expect(stem('bass')).toMatchObject({ value: 1, pending: null })
    expect(stem('drums').value).toBe(1)
  })

  it('a quick visit changes nothing', () => {
    engine.start()
    at(3)
    engine.send('enter', '1')
    at(3.5)
    engine.send('leave', '1')
    at(6)
    expect(stem('bass')).toMatchObject({ value: 0, target: 0, pending: null })
  })

  it('leaving one area leaves the other alone', () => {
    engine.start()
    at(1)
    engine.send('enter', '1')
    engine.send('enter', '2')
    at(5)
    engine.send('leave', '1')
    at(8)
    expect([stem('drums').value, stem('bass').value, stem('flute').value]).toEqual([1, 0, 1])
  })

  it('an unrelated change, or an edit, does not hurry one that waits', () => {
    const cue = addState(addRule(areas(), { on: 'boom', state: 'loud', quantize: 'now' }), { name: 'loud', mix: { drums: 0.5 } })
    engine.setCue(cue)
    engine.start()
    at(3)
    engine.send('enter', '1')
    expect(engine.send('boom').stems.map((change) => change.stem)).toEqual(['drums'])
    engine.setCue(updateStem(cue, 'bass', { volume: 0.7 }))
    expect(stem('bass').pending?.at).toBeCloseTo(4.1)
  })

  it('events before the start decide what it starts with', () => {
    engine.send('enter', '1')
    engine.start()
    expect(stem('bass').value).toBe(1)
  })

  it('reset goes back to the first state', () => {
    engine.start()
    engine.send('enter', '1')
    engine.reset()
    expect(engine.snapshot().states).toEqual(['base'])
    expect(stem('bass')).toMatchObject({ target: 0, pending: null })
  })

  it('unknown events do nothing', () => {
    expect(engine.send('sneeze')).toEqual({ stems: [], section: null })
  })
})

it('refuses a cue that makes no sense', () => {
  expect(() => engine.setCue({ ...areas(), bpm: 0 })).toThrow(/BPM/)
})

describe('sections', () => {
  /** Section a is 4 bars (8 s), b is 2 bars. The drums belong to neither. */
  function sections(quantize: 'now' | 'bar' | 'loop'): Cue {
    let cue = addStem(createCue(), { name: 'drums', assetId: 'drums.ogg' })
    cue = addSection(addSection(cue, { name: 'a', bars: 4 }), { name: 'b', bars: 2 })
    cue = addStem(cue, { name: 'bass', assetId: 'bass.ogg', section: 'a' })
    cue = addStem(cue, { name: 'flute', assetId: 'flute.ogg', section: 'b' })
    cue = { ...addState(cue, { name: 'base', mix: { drums: 1 }, section: 'a' }), initial: 'base' }
    cue = addState(cue, { name: 'cave', section: 'b' })
    return addRule(cue, { on: 'enter', off: 'leave', state: 'cave', quantize, fade: 0.02 })
  }
  const play = (quantize: 'now' | 'bar' | 'loop') => {
    engine.setCue(sections(quantize))
    engine.start()
  }

  it('starts with the first section only', () => {
    engine.setCue(sections('bar'))
    expect([stem('bass').value, stem('flute').value]).toEqual([1, 0])
    engine.start()
    expect(context.sources).toHaveLength(2)
    expect([stem('drums').value, stem('bass').value, stem('flute').value]).toEqual([1, 1, 0])
  })

  it('switches on the bar, to the beginning of the other one', () => {
    play('bar')
    at(3)
    expect(engine.send('enter')).toEqual({ stems: [], section: { to: 'b', at: 4.1 } })
    expect(context.sources[2]!.started).toEqual({ when: 4.1, offset: 0 })
    expect(engine.snapshot()).toMatchObject({ section: 'a', nextSection: { to: 'b', at: 4.1 } })
    expect(stem('bass')).toMatchObject({ value: 1, target: 0, pending: { at: 4.1 } })
    at(4.11)
    expect([stem('bass').value, stem('flute').value].map((value) => value.toFixed(2))).toEqual(['0.50', '0.50'])
    at(4.7)
    expect(engine.snapshot()).toMatchObject({ section: 'b', nextSection: null, position: { bar: 0, beat: 1 } })
    expect([stem('drums').value, stem('bass').value, stem('flute').value]).toEqual([1, 0, 1])
    expect(context.sources[1]!.stopped).not.toBeNull()
  })

  it('waits for the end of the loop of the section that plays', () => {
    play('loop')
    at(3)
    expect(engine.send('enter').section?.at).toBeCloseTo(8.1)
    at(9)
    expect(engine.send('leave').section?.at).toBeCloseTo(12.1)
  })

  it('going back before the switch cancels it', () => {
    play('bar')
    at(3)
    engine.send('enter')
    at(3.5)
    expect(engine.send('leave').section?.to).toBe('a')
    expect(context.sources[2]!.stopped).not.toBeNull()
    at(6)
    expect(engine.snapshot()).toMatchObject({ section: 'a', nextSection: null })
    expect(stem('bass')).toMatchObject({ value: 1, pending: null })
  })

  it('a switch at once keeps the beat', () => {
    play('now')
    at(4.8)
    engine.send('enter')
    // 0.7 s into the bar that began at 4.1, so 0.7 s into the section, plus the time it takes to start.
    const { when, offset } = context.sources[2]!.started!
    expect(when - offset).toBeCloseTo(4.1)
  })

  it('survives losing the section that plays', () => {
    play('bar')
    at(3)
    engine.setCue(removeSection(sections('bar'), 'a'))
    at(4)
    expect(engine.snapshot()).toMatchObject({ section: null, nextSection: null })
    expect(stem('drums').value).toBe(1)
  })
})

describe('effects', () => {
  it('are made only for stems that use them, and once for all', () => {
    engine.start()
    expect(context.effects).toEqual([])
    engine.setCue(updateStem(updateStem(areas(), 'drums', { reverb: reverb(0.5) }), 'bass', { reverb: reverb(0.2), echo: echo(0.3) }))
    const made = context.effects.length
    expect(context.effects.filter((kind) => kind === 'convolver')).toHaveLength(1)
    expect(context.sources).toHaveLength(3)
    engine.setCue(updateStem(areas(), 'drums', { reverb: reverb(0.6) }))
    expect(context.effects).toHaveLength(made)
    // Another room is another effect.
    engine.setCue(updateStem(updateStem(areas(), 'drums', { reverb: reverb(0.6) }), 'bass', { reverb: { ...reverb(0.6), seconds: 4 } }))
    expect(context.effects).toHaveLength(made + 1)
  })

  it('filters are made only where they take something away, and follow edits', () => {
    engine.setCue(updateStem(updateStem(areas(), 'bass', { highCut: 800 }), 'drums', { lowCut: 20, highCut: 20_000 }))
    engine.start()
    expect(context.filters.map(({ type, frequency }) => [type, frequency.value])).toEqual([['lowpass', 800]])
    const { length } = context.sources
    engine.setCue(updateStem(areas(), 'bass', { highCut: 500 }))
    expect(context.sources).toHaveLength(length)
    expect(context.filters[0]!.frequency.calls.at(-1)).toMatchObject({ kind: 'target', value: 500 })
    // Another filter needs another chain, and so does none.
    engine.setCue(updateStem(areas(), 'bass', { highCut: 500, lowCut: 100 }))
    expect(context.filters.map(({ type }) => type)).toEqual(['lowpass', 'highpass', 'lowpass'])
    engine.setCue(areas())
    expect(context.filters).toHaveLength(3)
    expect(context.sources).toHaveLength(length + 2)
  })

  it('are made anew for other settings', () => {
    engine.setCue(updateStem(areas(), 'drums', { echo: echo(0.5) }))
    engine.start()
    engine.setCue(updateStem(areas(), 'drums', { echo: { amount: 0.5, beats: 1, repeat: 0 } }))
    // The first echo, one delay for each repeat, and then one that doesn't repeat.
    expect(context.effects).toHaveLength(echoRepeats(DEFAULT_ECHO.repeat) + 1)
  })
})

describe('seeking', () => {
  const offsets = () => context.sources.filter((source) => source.loop && source.stopped === null).map((source) => source.started!.offset)
  const beats = () => {
    const { bar, beat, phase } = engine.snapshot().position!
    return bar * 4 + beat + phase
  }

  it('starts at the beat that was chosen, every time', () => {
    engine.seek(5)
    engine.start()
    expect(offsets()).toEqual([2.5, 2.5, 2.5])
    expect(beats()).toBeCloseTo(5)
    at(1.1)
    expect(beats()).toBeCloseTo(7)
    engine.stop()
    engine.start()
    expect(beats()).toBeCloseTo(5)
  })

  it('goes there while it plays', () => {
    engine.start()
    at(3)
    engine.seek(14)
    at(3.1)
    expect(beats()).toBeCloseTo(14)
    at(4.6)
    // Past the end of the loop.
    expect(beats()).toBeCloseTo(1)
    expect(() => engine.seek(-1)).toThrow()
  })

  it('repeats a range, and goes on from there without it', () => {
    engine.setRange({ from: 4, to: 6 })
    engine.start()
    const playing = context.sources.filter((source) => source.loop && source.stopped === null)
    expect(playing.map(({ loopEnd, started }) => [loopEnd, started!.offset])).toEqual([[1, 0], [1, 0], [1, 0]])
    at(0.1 + 2.75)
    expect(beats()).toBeCloseTo(5.5)
    engine.setRange(null)
    at(2.95)
    expect(beats()).toBeCloseTo(5.5)
    at(3.95)
    expect(beats()).toBeCloseTo(7.5)
    expect(() => engine.setRange({ from: 2, to: 2 })).toThrow()
  })

  it('keeps its place in a range that is set around it', () => {
    engine.start()
    at(0.1 + 2.5)
    engine.setRange({ from: 4, to: 8 })
    at(0.2 + 2.5)
    expect(beats()).toBeCloseTo(5)
    engine.setRange({ from: 8, to: 9 })
    expect(beats()).toBeCloseTo(8)
  })

  it('counts from the start of a range for changes that wait', () => {
    engine.setRange({ from: 2, to: 5 })
    engine.start()
    at(1)
    const cue = addRule(areas(), { on: 'go', state: 'one', quantize: 'loop' })
    engine.setCue(cue)
    expect(engine.send('go').stems[0]!.at).toBeCloseTo(1.6)
  })
})

describe('an arrangement', () => {
  /** It plays the drums in bars 1 and 2, and the bass in all of them while area 1 is on. The bass also plays there by itself. */
  function live(always: Record<string, number> = { mix: 1 }): Cue {
    let cue = addStem(createCue(), { name: 'drums', assetId: 'drums.ogg' })
    cue = addStem(cue, { name: 'bass', assetId: 'bass.ogg' })
    cue = addStem(cue, {
      id: 'mix', name: 'Mix',
      arrangement: {
        bars: 4, tracks: [{ stem: 'drums', volume: 1, bars: [0, 1] }, { stem: 'bass', volume: 1, bars: [0, 1, 2, 3], states: ['one'] }],
      },
    })
    cue = { ...addState(cue, { name: 'always', mix: always }), initial: 'always' }
    cue = addState(cue, { name: 'one', mix: { bass: 1 } })
    cue = addRule(cue, { on: 'enter', off: 'leave', target: '1', state: 'one' })
    cue = addState(cue, { name: 'two', mix: { mix: 0 } })
    return addRule(cue, { on: 'enter', off: 'leave', target: '2', state: 'two' })
  }

  it('starts its stems, and a gate only for one that rests', () => {
    engine.setCue(live())
    engine.start()
    const gates = context.sources.filter((s) => s.buffer!.sampleRate === 8000)
    expect(gates.map((s) => [s.started, s.loop, s.loopEnd])).toEqual([[{ when: 0.1, offset: 0 }, true, 8]])
    expect(context.sources).toHaveLength(5)
    engine.stop()
    expect(context.sources.every((s) => s.stopped !== null)).toBe(true)
  })

  it('lets a track in and out with its area', () => {
    engine.setCue(live())
    engine.start()
    expect([stem('drums').value, stem('bass').value, stem('mix').value]).toEqual([1, 0, 1])
    at(3)
    expect(engine.send('enter', '1').stems).toEqual([{ stem: 'bass', to: 1, at: 4.1 }])
    at(5)
    expect(stem('bass')).toMatchObject({ value: 1, target: 1, resting: false })
    expect(engine.send('leave', '1').stems).toEqual([{ stem: 'bass', to: 0, at: 6.1 }])
  })

  it('hands a stem over without a change in it', () => {
    engine.setCue(live())
    engine.start()
    engine.send('enter', '1')
    at(5)
    // Without the arrangement the bass goes on by itself.
    expect(engine.send('enter', '2').stems).toEqual([{ stem: 'mix', to: 0, at: 6.1 }, { stem: 'drums', to: 0, at: 6.1 }])
    expect(stem('bass')).toMatchObject({ value: 1, target: 1, pending: null })
    at(6.35)
    expect(stem('bass').value).toBeCloseTo(0.5)
    at(8)
    expect([stem('bass').value, stem('drums').value]).toEqual([1, 0])
  })

  it('tells when a track rests, also in a range', () => {
    engine.setCue(live())
    engine.start()
    at(2)
    expect(stem('drums').resting).toBe(false)
    at(5)
    expect(stem('drums')).toMatchObject({ value: 1, resting: true })
    engine.setRange({ from: 0, to: 4 })
    at(8)
    expect(stem('drums').resting).toBe(false)
  })

  it('takes over new bars while it plays, and needs the audio of its stems only', () => {
    const cue = live()
    engine.setCue(cue)
    engine.start()
    at(1)
    const mix = cue.stems[2]!.arrangement!
    engine.setCue(updateStem(cue, 'mix', { arrangement: { ...mix, tracks: mix.tracks.map((track) => ({ ...track, bars: [3] })) } }))
    // Two voices end, and two begin with a gate each.
    expect(context.sources).toHaveLength(9)
    expect(stem('mix').loaded).toBe(true)
    engine.removeAudio('bass.ogg')
    expect(stem('mix').loaded).toBe(false)
  })
})
