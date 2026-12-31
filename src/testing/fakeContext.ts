// Just enough of an AudioContext for the engine's logic. scripts/audio-check.mjs tests the sound in a real browser.

export interface ParamCall {
  kind: 'set' | 'ramp' | 'target' | 'cancel'
  value: number
  time: number
}

class FakeParam {
  value = 1
  calls: ParamCall[] = []
  setValueAtTime(value: number, time: number) {
    this.calls.push({ kind: 'set', value, time })
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.calls.push({ kind: 'ramp', value, time })
  }
  setTargetAtTime(value: number, time: number) {
    this.calls.push({ kind: 'target', value, time })
  }
  cancelScheduledValues(time: number) {
    this.calls.push({ kind: 'cancel', value: 0, time })
  }
}

export class FakeSource {
  buffer: FakeBuffer | null = null
  loop = false
  loopStart = 0
  loopEnd = 0
  started: { when: number; offset: number } | null = null
  stopped: number | null = null
  onended: (() => void) | null = null
  connect<T>(node: T): T {
    return node
  }
  disconnect() {}
  start(when: number, offset: number) {
    this.started = { when, offset }
  }
  stop(when = 0) {
    this.stopped = when
  }
}

export class FakeBuffer {
  readonly numberOfChannels = 1
  readonly length: number
  readonly sampleRate: number
  constructor(length: number, sampleRate: number) {
    this.length = length
    this.sampleRate = sampleRate
  }
  get duration() {
    return this.length / this.sampleRate
  }
  getChannelData = (_channel?: number) => new Float32Array(this.length)
  copyToChannel() {}
}

export class FakeContext {
  currentTime = 0
  readonly sampleRate = 1000
  readonly destination = {}
  readonly sources: FakeSource[] = []
  createGain() {
    return { gain: new FakeParam(), connect: <T>(node: T) => node, disconnect() {} }
  }
  /** What was made of these, in order. */
  readonly effects: ('delay' | 'convolver')[] = []
  createDelay() {
    this.effects.push('delay')
    return { delayTime: new FakeParam(), connect: <T>(node: T) => node, disconnect() {} }
  }
  createConvolver() {
    this.effects.push('convolver')
    return { buffer: null, normalize: true, connect: <T>(node: T) => node, disconnect() {} }
  }
  readonly filters: { type: string; frequency: FakeParam }[] = []
  createBiquadFilter() {
    const filter = { type: '', frequency: new FakeParam(), Q: new FakeParam(), connect: <T>(node: T) => node, disconnect() {} }
    this.filters.push(filter)
    return filter
  }
  createIIRFilter = () => ({ connect: <T>(node: T) => node, disconnect() {} })
  createBufferSource() {
    const source = new FakeSource()
    this.sources.push(source)
    return source
  }
  createBuffer = (_channels: number, length: number, sampleRate: number) => new FakeBuffer(length, sampleRate)
  /** The bytes' length stands for the length in milliseconds. */
  decodeAudioData = async (bytes: ArrayBuffer) => new FakeBuffer(bytes.byteLength, this.sampleRate)
}
