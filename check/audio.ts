// Renders the engine to samples in a real browser and measures them. Run by scripts/audio-check.mjs.
import { addRule, addSection, addState, addStem, createCue, createEngine, type Cue, type Engine } from '../src/index.ts'

interface Result {
  name: string
  ok: boolean
  detail: string
}
type Moment = [time: number, run: (engine: Engine) => unknown]

const RATE = 44100
/** The engine's delay before the first sound. */
const START = 0.1

function buffer(seconds: number, fill: (data: Float32Array) => void): AudioBuffer {
  const made = new AudioBuffer({ length: Math.round(seconds * RATE), numberOfChannels: 1, sampleRate: RATE })
  const data = new Float32Array(made.length)
  fill(data)
  made.copyToChannel(data, 0)
  return made
}
const constant = (seconds: number) => buffer(seconds, (data) => data.fill(1))

/** A click on every beat, `shift` samples late, so that the stems can be told apart. */
const clicks = (seconds: number, bpm: number, shift: number) =>
  buffer(seconds, (data) => {
    for (let beat = 0; ; beat++) {
      const frame = Math.round((beat * 60 * RATE) / bpm) + shift
      if (frame >= data.length) break
      data[frame] = 1
    }
  })

async function render(cue: Cue, audio: Record<string, AudioBuffer>, seconds: number, moments: Moment[] = []) {
  const context = new OfflineAudioContext(1, Math.round(seconds * RATE), RATE)
  const engine = createEngine({ context, volume: 1 })
  engine.setCue(cue)
  for (const [id, one] of Object.entries(audio)) await engine.setAudio(id, one)
  engine.start()
  for (const [time, run] of moments) {
    void context.suspend(time).then(async () => {
      await run(engine)
      await context.resume()
    })
  }
  return (await context.startRendering()).getChannelData(0)
}

/** A cue with these stems, all of them heard. */
function together(names: string[], grid: Partial<Cue> = {}): Cue {
  let cue = createCue(grid)
  for (const name of names) cue = addStem(cue, { name, assetId: name })
  return { ...addState(cue, { name: 'all', mix: Object.fromEntries(names.map((name) => [name, 1])) }), initial: 'all' }
}

/** How many samples off the worst click is, for every stem. Infinity when one is missing. */
function worst(sound: Float32Array, bpm: number, shifts: number[], from = 0): number {
  let off = 0
  for (let beat = 0; ; beat++) {
    const base = START * RATE + (beat * 60 * RATE) / bpm
    if (base + 1000 > sound.length) return off
    if (base < from * RATE) continue
    for (const shift of shifts) {
      const near = Math.round(base + shift)
      let peak = near
      for (let i = near - 40; i <= near + 40; i++) if (Math.abs(sound[i] ?? 0) > Math.abs(sound[peak] ?? 0)) peak = i
      if (Math.abs(sound[peak] ?? 0) < 0.3) return Infinity
      off = Math.max(off, Math.abs(peak - base - shift))
    }
  }
}

const SHIFTS = [0, 100, 200]
const names = ['a', 'b', 'c']
const aligned = (off: number, limit: number) => ({ ok: off <= limit, detail: `worst click ${off.toFixed(2)} samples off (limit ${limit})` })

/** One stem of constant sound, heard while in the area. */
function area(quantize: 'now' | 'beat' | 'bar' | 'loop', fade: number): Cue {
  const cue = addState(addStem(createCue({ bars: 4 }), { name: 'a', assetId: 'a' }), { name: 'in', mix: { a: 1 } })
  return addRule(cue, { on: 'enter', off: 'leave', state: 'in', quantize, fade })
}
const enter: Moment[1] = (engine) => engine.send('enter')
const leave: Moment[1] = (engine) => engine.send('leave')
const value = (sound: Float32Array, time: number) => sound[Math.round(time * RATE)] ?? NaN
function biggestStep(sound: Float32Array) {
  let step = 0
  for (let i = 1; i < sound.length; i++) step = Math.max(step, Math.abs((sound[i] ?? 0) - (sound[i - 1] ?? 0)))
  return step
}

/** Section a of 4 bars, b of 2 bars while in the area, and a stem that belongs to neither. */
function twoSections(quantize: 'bar' | 'loop'): Cue {
  let cue = addSection(addSection(createCue(), { name: 'a', bars: 4 }), { name: 'b', bars: 2 })
  cue = addStem(addStem(cue, { name: 'a', assetId: 'a', section: 'a' }), { name: 'b', assetId: 'b', section: 'b' })
  cue = addStem(cue, { name: 'both', assetId: 'both' })
  cue = { ...addState(cue, { name: 'base', section: 'a', mix: { both: 1 } }), initial: 'base' }
  cue = addState(cue, { name: 'in', section: 'b' })
  return addRule(cue, { on: 'enter', off: 'leave', state: 'in', quantize, fade: 0.02 })
}

const checks: Record<string, () => Promise<{ ok: boolean; detail: string }>> = {
  async 'loops of 1, 8 and 32 bars stay together for 5 minutes'() {
    const audio = { a: clicks(2, 120, 0), b: clicks(16, 120, 100), c: clicks(64, 120, 200) }
    return aligned(worst(await render(together(names, { bars: 32 }), audio, 300), 120, SHIFTS), 0.01)
  },
  async 'also at a BPM whose bars are not whole samples'() {
    const bar = 240 / 133
    const audio = { a: clicks(bar, 133, 0), b: clicks(bar * 4, 133, 100), c: clicks(bar * 16, 133, 200) }
    return aligned(worst(await render(together(names, { bpm: 133 }), audio, 300), 133, SHIFTS), 2)
  },
  async 'also when a file is 10 ms short or long'() {
    const audio = { a: clicks(8, 120, 0), b: clicks(7.99, 120, 100), c: clicks(8.01, 120, 200) }
    return aligned(worst(await render(together(names), audio, 120), 120, SHIFTS), 0.01)
  },
  async 'a stem loaded while playing joins in place'() {
    const late = clicks(8, 120, 200)
    const audio = { a: clicks(8, 120, 0), b: clicks(8, 120, 100) }
    const sound = await render(together(names), audio, 60, [[11.3, (engine) => engine.setAudio('c', late)]])
    return aligned(worst(sound, 120, SHIFTS, 12), 0.01)
  },
  async 'a change begins on the bar and fades'() {
    const sound = await render(area('bar', 0.5), { a: constant(8) }, 8, [[3.3, enter]])
    const got = [4.09, 4.35, 4.61, 7].map((time) => value(sound, time))
    const ok = got.every((one, i) => Math.abs(one - [0, 0.5, 1, 1][i]!) < 0.01)
    return { ok, detail: `before, halfway, after, later: ${got.map((one) => one.toFixed(3)).join(', ')}` }
  },
  async 'entering and leaving before the bar changes nothing'() {
    const sound = await render(area('bar', 0.5), { a: constant(8) }, 8, [[2.5, enter], [3.3, leave]])
    const peak = sound.reduce((max, one) => Math.max(max, Math.abs(one)), 0)
    return { ok: peak === 0, detail: `peak ${peak}` }
  },
  async 'turning round in the middle of a fade makes no jump'() {
    const sound = await render(area('now', 1), { a: constant(8) }, 6, [[1, enter], [1.4, leave], [1.7, enter], [3, leave]])
    const step = biggestStep(sound)
    return { ok: step < 1e-3 && Math.max(...sound.subarray(RATE * 2.7, RATE * 2.9)) > 0.99, detail: `biggest step ${step.toExponential(1)}` }
  },
  async 'stopping makes no jump, and is silent soon'() {
    const sound = await render(together(['a']), { a: constant(8) }, 2, [[1, (engine) => engine.stop()]])
    const step = biggestStep(sound.subarray(RATE * 0.5))
    return { ok: step < 0.01 && value(sound, 1.1) === 0, detail: `biggest step ${step.toExponential(1)}` }
  },
  async 'another section starts from its beginning at the end of the loop'() {
    const rising = buffer(4, (data) => data.forEach((_, i) => (data[i] = i / data.length)))
    const sound = await render(twoSections('loop'), { a: constant(8), b: rising }, 14, [[3, enter]])
    const got = [8.05, 8.6, 10.1, 12.6].map((time) => value(sound, time))
    const ok = got.every((one, i) => Math.abs(one - [1, 0.125, 0.5, 0.125][i]!) < 0.001)
    return { ok, detail: `before, after 0.5 s, after 2 s, next round: ${got.map((one) => one.toFixed(3)).join(', ')}` }
  },
  async 'the crossfade between the same sound is not heard'() {
    const sound = await render(twoSections('bar'), { a: constant(8), b: constant(4) }, 12, [[1, enter], [5, leave]])
    const inside = sound.subarray(RATE * 0.2)
    const [low, high] = [inside.reduce((a, b) => Math.min(a, b)), inside.reduce((a, b) => Math.max(a, b))]
    return { ok: low > 0.999 && high < 1.001, detail: `from ${low.toFixed(4)} to ${high.toFixed(4)}` }
  },
  async 'beats stay in place through 40 switches, and so does what plays on'() {
    const audio = { a: clicks(8, 120, 0), b: clicks(4, 120, 0), both: clicks(8, 120, 100) }
    const moments = Array.from({ length: 40 }, (_, i): Moment => [3 + i * 4.7, i % 2 ? leave : enter])
    return aligned(worst(await render(twoSections('bar'), audio, 200, moments), 120, [0, 100]), 0.01)
  },
  async 'a cancelled switch is not heard'() {
    const sound = await render(twoSections('bar'), { a: constant(8), b: clicks(4, 120, 9) }, 8, [[2.5, enter], [3.3, leave]])
    const off = sound.subarray(RATE * 0.2).reduce((max, one) => Math.max(max, Math.abs(one - 1)), 0)
    return { ok: off < 1e-6, detail: `off by ${off}` }
  },
}

const results: Result[] = await Promise.all(
  Object.entries(checks).map(async ([name, run]) => {
    try {
      return { name, ...(await run()) }
    } catch (error) {
      return { name, ok: false, detail: String(error) }
    }
  }),
)
document.querySelector('#out')!.textContent = results.map(({ name, ok, detail }) => `${ok ? 'ok  ' : 'FAIL'}  ${name}: ${detail}`).join('\n')
await fetch('/__audio-check', { method: 'POST', body: JSON.stringify(results) })
