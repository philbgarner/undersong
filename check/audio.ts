// Renders the engine to samples in a real browser and measures them. Run by scripts/audio-check.mjs.
import { addRule, addSection, addState, addStem, createCue, createEngine, DEFAULT_ECHO, DEFAULT_REVERB, updateStem, type Arrangement, type Cue, type Engine } from '../src/index.ts'
import { filter } from '../src/effects/effects.ts'
import { createPattern, encodeLoop, mixArrangement, OPUS_RATE, PRESETS, putNote, renderPattern, renderRounds, renderWithTail } from '../src/synth/index.ts'

interface Result {
  name: string
  /** Null: this browser can't do what the check needs. */
  ok: boolean | null
  detail: string
}
type Moment = [time: number, run: (engine: Engine) => unknown]

const RATE = 44100
/** Firefox plays loops of whole samples only, so at some tempos they slowly drift. It also plays what fills up the last packet of an ogg file. */
const isFirefox = navigator.userAgent.includes('Firefox')

class Skipped extends Error {}
// Without it, nothing can happen in the middle of a sound that is worked out at once. What is played live is checked everywhere.
if (!('suspend' in OfflineAudioContext.prototype)) {
  Object.assign(OfflineAudioContext.prototype, { suspend() { throw new Skipped('this browser can\'t stop halfway') } })
}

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

async function render(cue: Cue, audio: Record<string, AudioBuffer>, seconds: number, moments: Moment[] = [], firsts: Record<string, AudioBuffer> = {}) {
  const context = new OfflineAudioContext(1, Math.round(seconds * RATE), RATE)
  const engine = createEngine({ context, volume: 1 })
  engine.setCue(cue)
  for (const [id, one] of Object.entries(audio)) await engine.setAudio(id, one, firsts[id])
  engine.start()
  for (const [time, run] of moments) {
    void context.suspend(time).then(async () => {
      await run(engine)
      await context.resume()
    })
  }
  return (await context.startRendering()).getChannelData(0)
}

/** Plays in real time, as in a game. Returns what was heard by the time of the context. */
async function listen(play: (engine: Engine, context: AudioContext) => Promise<void>): Promise<(time: number) => number> {
  const context = new AudioContext({ sampleRate: RATE })
  await context.resume()
  const code = 'registerProcessor("ear", class extends AudioWorkletProcessor { process([input]) { if (input[0]) this.port.postMessage([currentFrame, input[0].slice()]); return true } })'
  await context.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
  const ear = new AudioWorkletNode(context, 'ear')
  const sound = new Float32Array(20 * RATE)
  ear.port.onmessage = ({ data: [frame, part] }: MessageEvent<[number, Float32Array]>) => {
    if (frame + part.length <= sound.length) sound.set(part, frame)
  }
  // It gives nothing back, so nobody has to hear the check.
  ear.connect(context.destination)
  const engine = createEngine({ context, destination: ear, volume: 1 })
  // On a busy computer the sound takes a moment to start.
  while (context.currentTime === 0) await pause(0.02)
  await play(engine, context)
  engine.dispose()
  await context.close()
  return (time) => value(sound, time)
}
const pause = (seconds: number) => new Promise((done) => setTimeout(done, seconds * 1000))

/** A cue with these stems, all of them heard. */
function together(names: string[], grid: Partial<Cue> = {}): Cue {
  let cue = createCue(grid)
  for (const name of names) cue = addStem(cue, { name, assetId: name })
  return { ...addState(cue, { name: 'all', mix: Object.fromEntries(names.map((name) => [name, 1])) }), initial: 'all' }
}

/** An arrangement named "mix" that always plays, with its stems a, b and so on. */
function live(arrangement: Arrangement, grid: Partial<Cue>): Cue {
  let cue = createCue(grid)
  for (const { stem } of arrangement.tracks) cue = addStem(cue, { name: stem, assetId: stem })
  cue = addStem(cue, { name: 'mix', arrangement })
  return { ...addState(cue, { name: 'always', mix: { mix: 1 } }), initial: 'always' }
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

/** Whether an ogg file is as long as it should be. */
const isLength = (got: number, wanted: number, rate: number) => got >= wanted - 1 && got <= wanted + (isFirefox ? 0.02 * rate : 1)

/** Four bars at 133 BPM, which is no whole number of Opus packets, of tones that fit the loop: any seam is a fault. */
async function oggTrial(rate: number) {
  const frames = Math.round((960 / 133) * OPUS_RATE)
  const tone = (cycles: number, i: number) => 0.3 * Math.sin((2 * Math.PI * cycles * i) / frames)
  const left = Float32Array.from({ length: frames }, (_, i) => tone(1588, i) + tone(3000, i))
  const right = Float32Array.from({ length: frames }, (_, i) => tone(2100, i))
  const file = await encodeLoop([left, right])
  const decoded = await new OfflineAudioContext(2, 1, rate).decodeAudioData(await file.arrayBuffer())
  const length = Math.round((frames * rate) / OPUS_RATE)
  const heard = decoded.getChannelData(0)
  const expected = (i: number) => {
    const at = (i * OPUS_RATE) / rate
    return tone(1588, at) + tone(3000, at)
  }
  /** The biggest difference around the point where the loop repeats, and elsewhere. */
  const off = (from: number, to: number) => {
    let worst = 0
    for (let i = from; i < to; i++) worst = Math.max(worst, Math.abs((heard[i] ?? 0) - expected(i)))
    return worst
  }
  const [start, middle, end] = [off(0, 500), off(length / 2 - 500, length / 2 + 500), off(length - 500, length - 1)]
  const ok = isLength(decoded.length, length, rate) && Math.max(start, middle, end) < 0.05
  const sizes = `${decoded.length - length} samples too long, ${Math.round(file.size / 1024)} kB`
  return { ok, detail: `${sizes}, off by ${[start, middle, end].map((one) => one.toFixed(4)).join(', ')} at the start, middle, end` }
}

const checks: Record<string, () => Promise<{ ok: boolean; detail: string }>> = {
  async 'loops of 1, 8 and 32 bars stay together for 5 minutes'() {
    const audio = { a: clicks(2, 120, 0), b: clicks(16, 120, 100), c: clicks(64, 120, 200) }
    return aligned(worst(await render(together(names, { bars: 32 }), audio, 300), 120, SHIFTS), 0.01)
  },
  async 'also at a BPM whose bars are not whole samples'() {
    const bar = 240 / 133
    const audio = { a: clicks(bar, 133, 0), b: clicks(bar * 4, 133, 100), c: clicks(bar * 16, 133, 200) }
    return aligned(worst(await render(together(names, { bpm: 133 }), audio, 300), 133, SHIFTS), isFirefox ? 12 : 2)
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
  async 'the echo lands on the beat, and rings on when its section is over'() {
    // One click at the start of section a. Section b, which is silent, takes over after a bar.
    const cue = updateStem(twoSections('bar'), 'a', { echo: { amount: 1, beats: 1.5, repeat: 0.8 } })
    const click = buffer(8, (data) => (data[0] = 1))
    const sound = await render(cue, { a: click }, 5, [[1, enter]])
    const peaks = [0, 1, 2, 3].map((n) => {
      const near = Math.round((START + n * 0.75) * RATE)
      const part = sound.subarray(near - 200, near + 200)
      return { off: part.reduce((best, one, i) => (one > (part[best] ?? 0) ? i : best), 0) - 200, height: Math.max(...part) }
    })
    const ok = peaks.every(({ off, height }) => Math.abs(off) <= 1 && height > 0.05) && Math.abs(peaks[1]!.height - 1) < 0.05
    return { ok, detail: peaks.map(({ off, height }) => `${height.toFixed(2)} (${off} samples off)`).join(', ') }
  },
  async 'the reverb is about as loud as the sound, dies away, and stopping ends it'() {
    // The same noise every time.
    let seed = 1
    const noise = buffer(8, (data) => data.forEach((_, i) => (data[i] = (seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5)))
    // All of noise comes back only from a room that takes no highs away.
    const wet = (highCut: number) => updateStem(area('now', 0.01), 'a', { reverb: { ...DEFAULT_REVERB, amount: 1, seconds: 1.5, highCut } })
    const run = (last: Moment, highCut = 20_000) => render(wet(highCut), { a: noise }, 6, [[0.2, enter], last])
    const level = (sound: Float32Array, from: number) => {
      const part = sound.subarray(RATE * from, RATE * (from + 0.2))
      return Math.sqrt(part.reduce((sum, one) => sum + one * one, 0) / part.length)
    }
    const [left, stopped, dark] = await Promise.all([run([3, leave]), run([3, (engine) => engine.stop()]), run([3, leave], 1000)])
    const got = [level(left, 2.5), level(left, 3.05), level(left, 3.5), level(left, 5.5), level(stopped, 3.1), level(dark, 3.05)]
    const dry = 0.5 / Math.sqrt(3)
    const ok = got[0]! > dry * 1.2 && got[0]! < dry * 1.7 && got[1]! > dry * 0.25 && got[2]! < got[1]! && got[2]! > 0.005 && got[3]! < 0.001 && got[4]! < 1e-4 && got[5]! > 0.005 && got[5]! < got[1]! / 2
    return { ok, detail: `with the sound, just after, later, at the end, stopped, and just after with a dark one: ${got.map((one) => one.toFixed(4)).join(', ')}` }
  },
  async 'filters sound the same in the engine and in an arrangement'() {
    let seed = 1
    const noise = buffer(8, (data) => data.forEach((_, i) => (data[i] = (seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5)))
    const cue = updateStem(together(['a']), 'a', { lowCut: 300, highCut: 2500 })
    const sound = await render(cue, { a: noise }, 3)
    const expected = filter(filter(noise.getChannelData(0), RATE, 'lowCut', 300), RATE, 'highCut', 2500)
    let off = 0
    for (let i = 0; i < 2 * RATE; i++) off = Math.max(off, Math.abs((sound[START * RATE + i] ?? 0) - (expected[i] ?? 0)))
    return { ok: off < 1e-4, detail: `off by ${off.toExponential(1)}` }
  },
  async 'an arrangement sounds live as it does mixed down, also after many repeats'() {
    // Three stems of 1, 2 and 3 bars in 4: the last one has to start anew each time around. At a BPM that is no whole number of samples.
    const grid = { bpm: 133, beatsPerBar: 4 }
    const bar = (60 / grid.bpm) * 4
    const tones = { a: 1, b: 2, c: 3 }
    const audio = Object.fromEntries(Object.entries(tones).map(([id, bars]) =>
      [id, buffer(bars * bar, (data) => data.forEach((_, i) => (data[i] = 0.3 * Math.sin((2 * Math.PI * 40 * bars * i) / data.length))))]))
    const arrangement: Arrangement = {
      bars: 4, tracks: [{ stem: 'a', volume: 0.5, bars: [0, 2] }, { stem: 'b', volume: 1, bars: [1, 2, 3] }, { stem: 'c', volume: 0.7, bars: [0, 1, 2, 3] }],
    }
    const cue = live(arrangement, grid)
    const rounds = 30
    const sound = await render(cue, audio, START + rounds * 4 * bar)
    const ingredients = new Map(Object.entries(audio).map(([id, one]) => [id, { channels: [one.getChannelData(0)] }]))
    const [mixed] = mixArrangement(arrangement, grid, RATE, ingredients)
    const offIn = (round: number) => {
      const from = Math.round((START + round * 4 * bar) * RATE)
      let off = 0
      for (let i = 0; i < mixed.length - 2; i++) off = Math.max(off, Math.abs((sound[from + i] ?? 0) - (mixed[i] ?? 0)))
      return off
    }
    const [first, last] = [offIn(0), offIn(rounds - 1)]
    // The tones move by up to 0.02 a sample, and a line can fall between two samples.
    return { ok: first < 0.03 && last < (isFirefox ? 0.05 : 0.03), detail: `off by ${first.toFixed(4)} at first, ${last.toFixed(4)} after ${rounds} rounds` }
  },
  async 'a track of an arrangement waits for its area, and is never heard twice'() {
    const arrangement: Arrangement = { bars: 2, tracks: [{ stem: 'a', volume: 0.5, bars: [0] }, { stem: 'b', volume: 0.25, bars: [0, 1], states: ['one'] }] }
    let cue = addState(live(arrangement, {}), { name: 'one', mix: { b: 1 } })
    cue = addRule(cue, { on: 'enter', off: 'leave', target: '1', state: 'one', fade: 0.1 })
    cue = addState(cue, { name: 'quiet', mix: { mix: 0 } })
    cue = addRule(cue, { on: 'enter', off: 'leave', target: '2', state: 'quiet', fade: 0.1 })
    const go = (event: string, area: string): Moment[1] => (engine) => engine.send(event, area)
    const sound = await render(cue, { a: constant(2), b: constant(4) }, 15, [[3, go('enter', '1')], [7, go('enter', '2')], [11, go('leave', '1')]])
    // Bars begin at 0.1, 2.1, 4.1 and so on. Without the arrangement, the stem of the area plays by itself, at its own volume.
    const got = [1, 2.09, 2.2, 4.05, 4.15, 5, 7, 9, 11, 13].map((time) => value(sound, time))
    const expected = [0.5, 0.5, 0, 0, 0.625, 0.75, 0.25, 1, 1, 0]
    const off = Math.max(...got.map((one, i) => Math.abs(one - (expected[i] ?? 0))))
    return { ok: off < 0.01, detail: got.map((one) => one.toFixed(3)).join(', ') }
  },
  async 'the end of a loop rings on only where it was played just before'() {
    // A loop of a bar at 0.2, and 0.5 more in its first quarter once it has been played.
    const loop = buffer(2, (data) => data.forEach((_, i) => (data[i] = i < data.length / 4 ? 0.7 : 0.2)))
    const first = buffer(2, (data) => data.fill(0.2))
    const alone = await render(together(['a']), { a: loop }, 5, [], { a: first })
    const arrangement: Arrangement = { bars: 4, tracks: [{ stem: 'a', volume: 1, bars: [0, 1, 3] }] }
    const mixed = await render(live(arrangement, {}), { a: loop }, 11, [], { a: first })
    // Beats 5 to 8 of 4 bars: the range begins with the second round, which is a first one here.
    const long = buffer(8, (data) => data.forEach((_, i) => (data[i] = i < data.length / 8 ? 0.7 : 0.2)))
    const range = await render(together(['a']), { a: long }, 5, [[0, (engine) => engine.setRange({ from: 0, to: 4 })]], { a: buffer(8, (data) => data.fill(0.2)) })
    const got = [...[0.2, 1, 2.2, 4.2].map((time) => value(alone, time)), ...[0.2, 2.2, 4.2, 6.2, 8.2].map((time) => value(mixed, time)), value(range, 0.2), value(range, 2.3)]
    const expected = [0.2, 0.2, 0.7, 0.7, 0.2, 0.7, 0, 0.2, 0.7, 0.2, 0.2]
    const off = Math.max(...got.map((one, i) => Math.abs(one - (expected[i] ?? 0))))
    return { ok: off < 0.001, detail: got.map((one) => one.toFixed(2)).join(', ') }
  },
  async 'a file with its tail after the last bar rings on the same, and so does an ogg'() {
    const file = buffer(2.5, (data) => data.forEach((_, i) => (data[i] = i < 2 * RATE ? 0.2 : 0.5)))
    const cue = (bars?: number) => updateStem(together(['a']), 'a', bars === undefined ? {} : { bars })
    const [guessed, told] = [await render(cue(), { a: file }, 7), await render(cue(1), { a: file }, 7)]
    const got = [0.2, 1, 2.2, 3, 4.2, 6.2].map((time) => value(guessed, time))
    const off = Math.max(...got.map((one, i) => Math.abs(one - ([0.2, 0.2, 0.7, 0.2, 0.7, 0.7][i] ?? 0))), ...got.map((one, i) => Math.abs(one - value(told, [0.2, 1, 2.2, 3, 4.2, 6.2][i] ?? 0))))
    const grid = { bpm: 120, beatsPerBar: 4 }
    const pattern = putNote(createPattern(PRESETS.find(({ id }) => id === 'pluck')!, { bars: 1 }), { step: 14, length: 2, pitch: 69, volume: 1 })
    const whole = renderWithTail(pattern, grid, OPUS_RATE)
    const read = await new OfflineAudioContext(2, 1, OPUS_RATE).decodeAudioData(await (await encodeLoop(whole, 2 * OPUS_RATE)).arrayBuffer())
    const loudest = (from: number, to: number) => read.getChannelData(0).slice(from * OPUS_RATE, to * OPUS_RATE).reduce((most, one) => Math.max(most, Math.abs(one)), 0)
    const ok = off < 0.001 && isLength(read.length, whole[0].length, OPUS_RATE) && loudest(0, 0.5) < 1e-3 && loudest(2, 2.1) > 0.02
    return { ok, detail: `${got.map((one) => one.toFixed(2)).join(', ')}. The ogg: ${loudest(0, 0.5).toExponential(1)} at the start, ${loudest(2, 2.1).toFixed(2)} after its bar, ${read.length - whole[0].length} samples too long, off by ${off.toExponential(1)}` }
  },
  async 'a loop that is left at its end rings on over the next one, which starts clean'() {
    // Section a is a loop of 4 bars at 0.2, and 0.5 more in its first quarter once it has been played. Section b is the same at 0.1 and 0.3.
    const rounds = (seconds: number, low: number, more: number) => [buffer(seconds, (data) => data.forEach((_, i) => (data[i] = i < data.length / 4 ? low + more : low))), buffer(seconds, (data) => data.fill(low))] as const
    const [[a, firstA], [b, firstB]] = [rounds(8, 0.2, 0.5), rounds(4, 0.1, 0.3)]
    const play = (quantize: 'bar' | 'loop', moments: Moment[]) => render(twoSections(quantize), { a, b }, 14, moments, { a: firstA, b: firstB })
    const left = await play('loop', [[3, enter]])
    const stayed = await play('loop', [[3, enter], [5, leave]])
    const onBar = await play('bar', [[3, enter]])
    // A stem that belongs to no section, left by itself.
    const alone = addRule({ ...area('loop', 0.02), initial: 'in' }, { on: 'go', state: 'none', quantize: 'loop', fade: 0.02 })
    const single = await render({ ...alone, states: [...alone.states, { id: 'none', name: 'none', mix: { a: 0 }, priority: 1 }] } as Cue, { a }, 12, [[3, (engine) => engine.send('go')]], { a: firstA })
    const got = [
      ...[7, 8.2, 10, 11, 12.3].map((time) => value(left, time)), ...[7, 8.2, 10, 11].map((time) => value(stayed, time)),
      ...[4, 4.1 + 0.175, 5].map((time) => value(onBar, time)), ...[7, 8.2, 10, 11].map((time) => value(single, time)),
    ]
    const expected = [0.2, 0.6, 0.6, 0.1, 0.4, 0.2, 0.7, 0.7, 0.2, 0.2, 0.2, 0.1, 0.2, 0.5, 0.5, 0]
    const off = Math.max(...got.map((one, i) => Math.abs(one - (expected[i] ?? 0))))
    return { ok: off < 0.002, detail: got.map((one) => one.toFixed(2)).join(', ') }
  },
  async 'what is listened to is what the stem adds, with its fades and its tail'() {
    const sound = buffer(8, (data) => data.forEach((_, i) => (data[i] = i < data.length / 4 ? 0.7 : 0.2)))
    const audio = { a: sound, b: constant(4) }
    const firsts = { a: buffer(8, (data) => data.fill(0.2)) }
    const cue = updateStem(twoSections('loop'), 'a', { volume: 0.5 })
    const through = async (id: string | null) => {
      const context = new OfflineAudioContext(1, 12 * RATE, RATE)
      const engine = createEngine({ context, volume: id === null ? 1 : 0 })
      // One before the music, which goes on through the change of section.
      if (id !== null) engine.listen(id).connect(context.destination)
      engine.setCue(cue)
      for (const [key, one] of Object.entries(audio)) await engine.setAudio(key, one, firsts[key as 'a'])
      engine.start()
      void context.suspend(3).then(async () => {
        engine.send('enter')
        await context.resume()
      })
      return (await context.startRendering()).getChannelData(0)
    }
    const [all, a, b] = [await through(null), await through('a'), await through('b')]
    const off = all.reduce((most, one, i) => Math.max(most, Math.abs(one - (a[i] ?? 0) - (b[i] ?? 0))), 0)
    return { ok: off < 1e-5 && Math.abs(value(a, 9) - 0.25) < 0.001, detail: `together off by ${off.toExponential(1)}, the tail at ${value(a, 9).toFixed(3)}` }
  },
  async 'with its first round, a loop still has no seam'() {
    const { loop, first } = renderRounds(putNote(createPattern(PRESETS.find(({ id }) => id === 'pad')!, { bars: 1 }), { step: 12, length: 4, pitch: 57, volume: 1 }), { bpm: 120, beatsPerBar: 4 }, RATE)
    const one = ([left]: readonly Float32Array[]) => buffer(2, (data) => data.set(left!))
    const sound = await render(together(['a']), { a: one(loop) }, 5, [], { a: one(first) })
    const [left] = loop
    let off = 0
    // From a little before the end of the first round.
    for (let i = -2000; i < left.length; i++) off = Math.max(off, Math.abs((sound[Math.round((START + 2) * RATE) + i] ?? 0) - (left.at(i % left.length) ?? 0)))
    // What rings on is let in 1 ms early. That step is far smaller than those of the wave itself, of 0.013.
    return { ok: off < 3e-3, detail: `off by ${off.toExponential(1)} from the loop itself, around the seam and after` }
  },
  async 'a big arrangement starts with all its stems at once'() {
    const names = Array.from({ length: 10 }, (_, i) => `s${i}`)
    const tracks = names.map((stem) => ({ stem, volume: 0.05, bars: [0, 5] }))
    let took = 0
    const heard = await listen(async (engine) => {
      engine.setCue(live({ bars: 32, tracks }, {}))
      for (const name of names) await engine.setAudio(name, constant(8))
      const before = performance.now()
      engine.start()
      took = performance.now() - before
      await pause(0.8)
    })
    let first = 0
    while (first < 20 * RATE && Math.abs(heard(first / RATE)) < 0.01) first++
    // Together they are 0.5. Without one of them it would be 0.45, but a browser may round off the edge a little.
    const least = Math.min(...Array.from({ length: 0.05 * RATE }, (_, i) => heard((first + i) / RATE)))
    return { ok: least > 0.46, detail: `at least ${least.toFixed(3)} from the first sample on (0.45 when one is late), start() took ${took.toFixed(0)} ms` }
  },
  async 'live: a count-in, a change on the bar, the click, other audio and stopping'() {
    // A beat is 0.25 s. One stem is always at 0.2, and another at 0.3 comes in with the area.
    const inside = addStem({ ...area('bar', 0.02), bpm: 240 }, { name: 'b', assetId: 'b' })
    const both = { ...inside, states: inside.states.map((state) => ({ ...state, mix: { ...state.mix, b: 1 } })) }
    const cue = { ...addState(both, { name: 'base', mix: { b: 1 } }), initial: 'base' }
    const flat = (level: number) => buffer(4, (data) => data.fill(level))
    let [begin, change, clicked, swapped, stopped] = [0, 0, 0, 0, 0]
    const heard = await listen(async (engine, context) => {
      engine.setCue(cue)
      await engine.setAudio('a', flat(0.3))
      await engine.setAudio('b', flat(0.2))
      const about = context.currentTime + START + 1
      engine.start({ countIn: 4 })
      await pause(1.5)
      change = engine.send('enter', '1').stems[0]?.at ?? 0
      // The clock can go on while it starts. A bar is a second, and the change is on one.
      begin = change - Math.round(change - about)
      await pause(1.3)
      engine.setClick(1)
      clicked = context.currentTime
      await pause(0.8)
      engine.setClick(0)
      await engine.setAudio('b', flat(0.4))
      swapped = context.currentTime
      await pause(0.5)
      engine.stop()
      stopped = context.currentTime
      await pause(0.6)
    })
    /** The loudest just after a time, above what is there otherwise. */
    const peak = (time: number, level: number) => Math.max(...Array.from({ length: 200 }, (_, i) => Math.abs(heard(time + i / RATE) - level)))
    const nextBeat = begin + Math.ceil((clicked + 0.05 - begin) / 0.25) * 0.25
    const counted = [0, 1, 2, 3].map((n) => peak(begin - 1 + n * 0.25, 0))
    const clicks = [0, 1].map((n) => peak(nextBeat + n * 0.25, 0.5))
    const levels = [begin - 0.1, begin + 0.1, change - 0.02, change + 0.1, swapped + 0.3, stopped + 0.4].map(heard)
    const ok = Math.min(...counted) > 0.2 && Math.min(...clicks) > 0.4 && levels.every((one, i) => Math.abs(one - ([0, 0.2, 0.2, 0.5, 0.7, 0][i] ?? 0)) < 0.01)
    const shown = (all: number[]) => all.map((one) => one.toFixed(2)).join(', ')
    return { ok, detail: `counted ${shown(counted)}, clicks ${shown(clicks)}, levels ${shown(levels)}` }
  },
  async 'moving a filter, or taking it away, makes no click'() {
    const tone = buffer(8, (data) => data.forEach((_, i) => (data[i] = 0.5 * Math.sin((2 * Math.PI * 100 * i) / RATE))))
    const plain = together(['a'])
    const cut = (highCut: number): Moment[1] => (engine) => engine.setCue(updateStem(plain, 'a', { highCut }))
    const step = biggestStep(await render(plain, { a: tone }, 4, [[1, cut(5000)], [1.5, cut(150)], [2, cut(2000)], [2.5, cut(20_000)]]))
    // The tone itself moves by 0.007 a sample.
    return { ok: step < 0.02, detail: `biggest step ${step.toFixed(4)}` }
  },
  async 'a stem without effects is the same next to one that has them'() {
    const plain = together(['a'])
    const more = updateStem(addStem(plain, { name: 'b', assetId: 'b' }), 'b', { echo: { ...DEFAULT_ECHO, amount: 1 }, reverb: { ...DEFAULT_REVERB, amount: 1 } })
    const audio = { a: clicks(8, 120, 0), b: constant(8) }
    const [one, two] = await Promise.all([render(plain, audio, 9), render(more, audio, 9)])
    const off = one.reduce((worst, value, i) => Math.max(worst, Math.abs(value - (two[i] ?? 0))), 0)
    return { ok: off < 1e-6, detail: `off by ${off}` }
  },
  async 'a count-in comes before the music, and the click stays on the beat'() {
    const context = new OfflineAudioContext(1, 40 * RATE, RATE)
    const engine = createEngine({ context, volume: 1 })
    // 7 beats at 97 BPM never fall on whole samples. The stem is a constant, so that clicks show on top of it.
    engine.setCue({ ...together(['a'], { bpm: 97, beatsPerBar: 7, bars: 1 }) })
    const beat = 60 / 97
    await engine.setAudio('a', buffer(7 * beat, (data) => data.fill(0.001)))
    engine.setClick(1)
    engine.start({ countIn: 7 })
    let [counted, playing] = [-1, -1]
    void context.suspend(START + 5 * beat).then(async () => {
      counted = engine.snapshot().countIn ?? -1
      await context.resume()
    })
    void context.suspend(START + 8 * beat).then(async () => {
      playing = engine.snapshot().countIn ?? 0
      await context.resume()
    })
    // Off for two beats, and on again.
    const [off, on] = [START + 20.5 * beat, START + 22.5 * beat]
    for (const [time, volume] of [[off, 0], [on, 1]] as const) void context.suspend(time).then(async () => {
      engine.setClick(volume)
      await context.resume()
    })
    const sound = (await context.startRendering()).getChannelData(0)
    const found: number[] = []
    for (let i = 0; i < sound.length; i++) {
      if (Math.abs(sound[i] ?? 0) < 0.05) continue
      found.push(i)
      i += Math.round(0.1 * RATE)
    }
    const wanted = Array.from({ length: Math.ceil((40 - START) / beat) }, (_, n) => n).filter((n) => n !== 21 && n !== 22).map((n) => (START + n * beat) * RATE)
    const furthest = Math.max(...wanted.map((at, i) => Math.abs((found[i] ?? Infinity) - at)))
    const silent = Math.abs(value(sound, START + 6.5 * beat))
    const ok = found.length === wanted.length && furthest < 3 && silent < 1e-6 && value(sound, START + 7.5 * beat) > 5e-4 && Math.abs(counted - 2) < 0.05 && playing === 0
    return { ok, detail: `${found.length} of ${wanted.length} clicks, at most ${furthest.toFixed(1)} samples off, with ${counted.toFixed(2)} beats to go after 5 of 7` }
  },
  async 'a count-in and the click are heard at any tempo'() {
    const context = new OfflineAudioContext(1, 10 * RATE, RATE)
    const engine = createEngine({ context, volume: 1 })
    engine.setCue(together(['a'], { bpm: 97, beatsPerBar: 3, bars: 1 }))
    engine.setClick(1)
    engine.start({ countIn: 3 })
    const sound = (await context.startRendering()).getChannelData(0)
    const peaks = Array.from({ length: 15 }, (_, n) => {
      const at = Math.round((START + (n * 60) / 97) * RATE)
      return Math.max(...sound.subarray(at, at + 200).map(Math.abs))
    })
    return { ok: Math.min(...peaks) > 0.4, detail: `the quietest of ${peaks.length} is ${Math.min(...peaks).toFixed(2)}` }
  },
  async 'a range repeats exactly, and seeking lands on the beat'() {
    // Beats 5 to 8 of a 4-bar loop with a click on each beat, louder on beat 5; then on from beat 13 of the whole.
    const audio = buffer(8, (data) => {
      for (let beat = 0; beat < 16; beat++) data[Math.round(beat * 0.5 * RATE)] = beat === 5 ? 1 : beat === 13 ? 0.8 : 0.4
    })
    const context = new OfflineAudioContext(1, 70 * RATE, RATE)
    const engine = createEngine({ context, volume: 1 })
    engine.setCue(together(['a'], { bars: 4 }))
    await engine.setAudio('a', audio)
    engine.setRange({ from: 5, to: 8 })
    engine.start()
    void context.suspend(61).then(() => {
      const { currentTime } = context
      engine.setRange(null)
      engine.seek(13)
      sought = currentTime + START
      return context.resume()
    })
    let sought = 0
    const sound = (await context.startRendering()).getChannelData(0)
    const near = (time: number) => Math.max(...[-1, 0, 1].map((by) => value(sound, time + by / RATE)))
    // The first click of all is under the short fade in.
    const range = Array.from({ length: 119 }, (_, i) => Math.abs(near(START + (i + 1) * 0.5) - ((i + 1) % 3 === 0 ? 1 : 0.4)))
    const after = [1, 2, 3, 4].map((beat) => near(sought + beat * 0.5))
    const worstOff = Math.max(...range, ...after.map((one) => Math.abs(one - 0.4)))
    return { ok: worstOff < 0.02, detail: `clicks off by ${worstOff.toFixed(3)} at most, after 60 s of repeats` }
  },
  async 'a range that cuts through a tone has no click'() {
    const audio = buffer(8, (data) => data.forEach((_, i) => (data[i] = 0.5 * Math.sin((2 * Math.PI * 100.3 * i) / RATE))))
    const context = new OfflineAudioContext(1, 4 * RATE, RATE)
    const engine = createEngine({ context, volume: 1 })
    engine.setCue(together(['a'], { bars: 4 }))
    await engine.setAudio('a', audio)
    engine.setRange({ from: 1.25, to: 2.5 })
    engine.start()
    const step = biggestStep((await context.startRendering()).getChannelData(0))
    return { ok: step < 0.03, detail: `biggest step ${step.toFixed(4)}` }
  },
  async 'loops cut out of one recording play their own part, alone and in an arrangement'() {
    // Every beat has a level of its own.
    const audio = buffer(20, (data) => data.forEach((_, i) => (data[i] = (Math.floor(i / (RATE / 2)) + 1) / 50)))
    let cue = addStem(createCue({ bars: 2 }), { name: 'a', assetId: 'x', from: 2.5, bars: 1 })
    cue = addStem(cue, { name: 'b', assetId: 'x', from: 10, bars: 1 })
    cue = addStem(cue, { name: 'mix', arrangement: { bars: 2, tracks: [{ stem: 'b', volume: 1, bars: [1] }] } })
    cue = { ...addState(cue, { name: 'all', mix: { a: 1, mix: 1 } }), initial: 'all' }
    const sound = await render(cue, { x: audio }, 12.5)
    // The sixth to the ninth beat of it, and in every other bar also the 21st to the 24th.
    const off = Array.from({ length: 24 }, (_, beat) => Math.abs(value(sound, START + 0.25 + beat / 2) - (6 + (beat % 4) + (beat % 8 >= 4 ? 21 + (beat % 4) : 0)) / 50))
    return { ok: Math.max(...off) < 0.001, detail: `off by ${Math.max(...off).toFixed(4)} at most` }
  },
  async 'a loop cut out of a recording has no click'() {
    const audio = buffer(8, (data) => data.forEach((_, i) => (data[i] = 0.5 * Math.sin((2 * Math.PI * 100.3 * i) / RATE))))
    const cue = { ...addState(addStem(createCue({ bars: 1 }), { name: 'a', assetId: 'x', from: 1.234, bars: 1 }), { name: 'all', mix: { a: 1 } }), initial: 'all' }
    const step = biggestStep((await render(cue, { x: audio }, 9)).subarray(Math.round(0.2 * RATE)))
    return { ok: step < 0.03, detail: `biggest step ${step.toFixed(4)}` }
  },
  async 'a loop from the synth has no seam as an ogg file'() {
    // A bell that is struck just before the end rings on over the seam.
    const bell = createPattern(PRESETS.find(({ id }) => id === 'bell'), { bars: 1 })
    const [left, right] = renderPattern(putNote(bell, { step: 14, length: 2, pitch: 72, volume: 1 }), { bpm: 133, beatsPerBar: 4 }, OPUS_RATE)
    const file = await encodeLoop([left, right])
    const heard = (await new OfflineAudioContext(2, 1, OPUS_RATE).decodeAudioData(await file.arrayBuffer())).getChannelData(0)
    const off = (from: number, to: number) => {
      let sum = 0
      for (let i = from; i < to; i++) sum += ((heard[i] ?? 0) - (left[i] ?? 0)) ** 2
      return Math.sqrt(sum / (to - from))
    }
    const size = left.length
    const [start, end] = [off(0, 500), off(size - 500, size)]
    return { ok: isLength(heard.length, size, OPUS_RATE) && start < 0.02 && end < 0.02, detail: `off by ${start.toFixed(4)} at the start, ${end.toFixed(4)} at the end` }
  },
  'an ogg loop keeps its length and has no seam': () => oggTrial(OPUS_RATE),
  'also when it plays at 44100 Hz': () => oggTrial(RATE),
}

const results: Result[] = await Promise.all(
  Object.entries(checks).map(async ([name, run]) => {
    try {
      return { name, ...(await run()) }
    } catch (error) {
      if (error instanceof Skipped) return { name, ok: null, detail: error.message }
      return { name, ok: false, detail: String(error) }
    }
  }),
)
document.querySelector('#out')!.textContent = results.map(({ name, ok, detail }) => `${ok === null ? 'skip' : ok ? 'ok  ' : 'FAIL'}  ${name}: ${detail}`).join('\n')
await fetch(`/__audio-check${location.search}`, { method: 'POST', body: JSON.stringify(results) })
