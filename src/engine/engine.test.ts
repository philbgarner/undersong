import { beforeEach, describe, expect, it } from 'vitest'
import { addRule, addState, addStem, createCue, updateStem } from '../model/ops.ts'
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
    expect(engine.send('enter', '1')).toEqual([{ stem: 'bass', to: 1, at: 4.1 }])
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
    expect(engine.send('boom').map((change) => change.stem)).toEqual(['drums'])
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
    expect(engine.send('sneeze')).toEqual([])
  })
})

it('refuses a cue that makes no sense', () => {
  expect(() => engine.setCue({ ...areas(), bpm: 0 })).toThrow(/BPM/)
})
