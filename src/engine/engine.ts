import { activeStates, direct, NO_DIRECTION, pruneDirection, resolveMix, type Direction } from '../model/director.ts'
import type { Cue, Rule, Stem } from '../model/types.ts'
import { validateCue } from '../model/validate.ts'
import { fitLength, nextBoundary, positionAt, type Position } from './clock.ts'
import { automation, laneTarget, laneValue, retarget, settle, steadyLane, type Lane, type Pending } from './lane.ts'

/** From start() to the first sound, so that every stem is ready by then. */
const START_DELAY = 0.1
/** A boundary closer than this is too late to schedule for: the next one is used. */
const LEAD = 0.01
/** The shortest fade. A jump in volume clicks. */
const MIN_FADE = 0.01
/** The time constant for volumes that move outside the lanes. */
const SMOOTHING = 0.005
/** The fade after an edit of the cue. */
const EDIT_FADE = 0.05

/** A URL, the bytes of an audio file, or audio that is already decoded. */
export type AudioInput = string | URL | Blob | ArrayBuffer | AudioBuffer

export interface AudioInfo {
  /** In seconds. */
  duration: number
  channels: number
  sampleRate: number
}

export interface EngineOptions {
  /** Default: a new AudioContext, which dispose() closes. */
  context?: BaseAudioContext
  /** Where the sound goes. Default: the context's destination. */
  destination?: AudioNode
  /** Of everything, from 0. Default 0.8, which leaves some room for stems that add up. */
  volume?: number
}

/** A change of one stem. `at` is in the context's time. */
export interface StemChange {
  stem: string
  to: number
  at: number
}

export interface StemSnapshot {
  /** The volume the states give it now, before the stem's own volume. */
  value: number
  /** Where that is going. */
  target: number
  /** A change that has not begun yet. */
  pending: Pending | null
  /** Whether its audio is there. */
  loaded: boolean
}

export interface EngineSnapshot {
  playing: boolean
  /** The context's time now. */
  time: number
  /** Null when not playing. */
  position: Position | null
  stems: ReadonlyMap<string, StemSnapshot>
  /** The ids of the active states, the deciding one first. */
  states: readonly string[]
}

export interface Engine {
  readonly context: BaseAudioContext
  /** Gives it the audio of an asset, instead of what it had. Can be done while playing. */
  setAudio(assetId: string, input: AudioInput): Promise<AudioInfo>
  removeAudio(assetId: string): void
  /** Also for edits while playing: only a new BPM or bar length starts the music again. Throws on a cue that validateCue rejects. */
  setCue(cue: Cue): void
  /** Call it from a click or key press the first time: browsers allow no sound before that. */
  start(): void
  /** What the events led to is kept, also of events sent while stopped. reset() forgets it. */
  stop(): void
  /** Something happened in the game, such as send('enter', 'crypt'). Returns the changes it leads to. */
  send(event: string, id?: string): StemChange[]
  /** Back to the first state, at once. */
  reset(): void
  setVolume(volume: number): void
  snapshot(): EngineSnapshot
  /** Called after everything that changes what will be heard. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void
  dispose(): void
}

interface Voice {
  assetId: string
  source: AudioBufferSourceNode
  /** Follows the lane. */
  fader: GainNode
  /** The stem's own volume. */
  trim: GainNode
}

export function createEngine(options: EngineOptions = {}): Engine {
  const context = options.context ?? new AudioContext()
  const master = context.createGain()
  master.gain.value = options.volume ?? 0.8
  master.connect(options.destination ?? context.destination)

  const audio = new Map<string, AudioBuffer>()
  /** Counts up per asset, so that slow loading can't overwrite what came later. */
  const versions = new Map<string, number>()
  const voices = new Map<string, Voice>()
  const lanes = new Map<string, Lane>()
  const listeners = new Set<() => void>()
  let cue: Cue | null = null
  let direction: Direction = NO_DIRECTION
  let startTime: number | null = null
  let disposed = false

  const now = () => context.currentTime
  const toFrame = (time: number) => Math.round(time * context.sampleRate) / context.sampleRate
  const notify = () => {
    for (const listener of [...listeners]) listener()
  }
  const bumpVersion = (assetId: string) => {
    const version = (versions.get(assetId) ?? 0) + 1
    versions.set(assetId, version)
    return version
  }

  function applyLane(id: string, time: number) {
    const lane = lanes.get(id)
    const gain = voices.get(id)?.fader.gain
    if (!lane || !gain) return
    gain.cancelScheduledValues(time)
    for (const step of automation(lane, time)) {
      if (step.kind === 'set') gain.setValueAtTime(step.value, step.time)
      else gain.linearRampToValueAtTime(step.value, step.time)
    }
  }

  /** A buffer that is at least as long as its loop: a loop end past the end of the audio would be ignored, and the stem would drift. */
  function atLeast(buffer: AudioBuffer, seconds: number): AudioBuffer {
    const frames = Math.ceil(seconds * buffer.sampleRate - 1e-3)
    if (buffer.length >= frames) return buffer
    const padded = context.createBuffer(buffer.numberOfChannels, frames, buffer.sampleRate)
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      padded.copyToChannel(buffer.getChannelData(channel), channel)
    }
    return padded
  }

  function startVoice(playing: Cue, stem: Stem, begin: number) {
    const buffer = audio.get(stem.assetId)
    if (!buffer) return
    const { seconds } = fitLength(playing, buffer.duration)
    const fader = context.createGain()
    const trim = context.createGain()
    const source = context.createBufferSource()
    source.buffer = atLeast(buffer, seconds)
    source.loop = true
    source.loopStart = 0
    source.loopEnd = seconds
    source.connect(fader).connect(trim).connect(master)

    // Together at the start. One that comes later begins as far into its loop as if it had been there all along.
    const time = now()
    const at = Math.max(begin, toFrame(time + LEAD))
    source.start(at, at === begin ? 0 : toFrame((at - begin) % seconds))
    voices.set(stem.id, { assetId: stem.assetId, source, fader, trim })
    if (at === begin) trim.gain.value = stem.volume
    else {
      trim.gain.setValueAtTime(0, time)
      trim.gain.setTargetAtTime(stem.volume, at, SMOOTHING)
    }
    applyLane(stem.id, time)
  }

  function stopVoice(id: string) {
    const voice = voices.get(id)
    if (!voice) return
    voices.delete(id)
    // A short fade first, as this can be in the middle of a sound.
    const time = now()
    const { gain } = voice.trim
    gain.cancelScheduledValues(time)
    gain.setTargetAtTime(0, time, SMOOTHING)
    voice.source.onended = () => voice.trim.disconnect()
    voice.source.stop(time + SMOOTHING * 7)
  }

  function stopVoices() {
    for (const id of [...voices.keys()]) stopVoice(id)
  }

  /** Makes the voices those of the cue. */
  function syncVoices() {
    if (!cue || startTime === null) return
    const stems = new Map(cue.stems.map((stem) => [stem.id, stem]))
    for (const [id, voice] of voices) {
      if (stems.get(id)?.assetId !== voice.assetId || !audio.has(voice.assetId)) stopVoice(id)
    }
    for (const stem of cue.stems) {
      const voice = voices.get(stem.id)
      if (!voice) startVoice(cue, stem, startTime)
      else voice.trim.gain.setTargetAtTime(stem.volume, now(), SMOOTHING)
    }
  }

  /** Lanes for the stems of the cue, at what the states ask for now. */
  function resetLanes() {
    lanes.clear()
    if (cue) for (const [id, volume] of resolveMix(cue, direction)) lanes.set(id, steadyLane(volume))
  }

  /**
   * Sends every stem to the volume the states now ask for. One that is on its way there already is left alone, unless
   * `mayHurry` lets it get there sooner.
   */
  function follow(timing: (stem: string) => { at: number; fade: number }, mayHurry: (stem: string) => boolean = () => false): StemChange[] {
    if (!cue) return []
    const changes: StemChange[] = []
    const time = now()
    for (const [id, to] of resolveMix(cue, direction)) {
      const before = settle(lanes.get(id) ?? steadyLane(0), time)
      if (laneTarget(before) === to && !(before.pending && mayHurry(id))) continue
      const { at, fade } = timing(id)
      const after = startTime === null ? steadyLane(to) : retarget(before, to, time, at, Math.max(MIN_FADE, fade))
      lanes.set(id, after)
      if (laneTarget(before) === to && after.pending?.at === before.pending?.at) continue
      applyLane(id, time)
      // A cancelled change takes effect at once.
      changes.push({ stem: id, to, at: after.pending?.at ?? time })
    }
    return changes
  }

  function begin() {
    if (!cue) return
    startTime = toFrame(now() + START_DELAY)
    resetLanes()
    for (const stem of cue.stems) startVoice(cue, stem, startTime)
  }

  function heardTime(): number {
    const latency = 'outputLatency' in context ? Number(context.outputLatency) : 0
    return now() - (Number.isFinite(latency) ? latency : 0)
  }

  async function decode(input: AudioInput): Promise<AudioBuffer> {
    if (typeof AudioBuffer !== 'undefined' && input instanceof AudioBuffer) return input
    let bytes: ArrayBuffer
    if (typeof input === 'string' || input instanceof URL) {
      const response = await fetch(input)
      if (!response.ok) throw new Error(`Could not load ${String(input).slice(0, 200)}: ${response.status}`)
      bytes = await response.arrayBuffer()
    } else if (input instanceof ArrayBuffer) {
      // Decoding takes the bytes away from their owner, so it gets a copy.
      bytes = input.slice(0)
    } else bytes = await (input as Blob).arrayBuffer()
    return context.decodeAudioData(bytes)
  }

  return {
    context,

    async setAudio(assetId, input) {
      const version = bumpVersion(assetId)
      const buffer = await decode(input)
      if (!disposed && versions.get(assetId) === version) {
        for (const [id, voice] of voices) if (voice.assetId === assetId) stopVoice(id)
        audio.set(assetId, buffer)
        syncVoices()
        notify()
      }
      return { duration: buffer.duration, channels: buffer.numberOfChannels, sampleRate: buffer.sampleRate }
    },

    removeAudio(assetId) {
      bumpVersion(assetId)
      if (!audio.delete(assetId)) return
      syncVoices()
      notify()
    },

    setCue(next) {
      const problems = validateCue(next)
      if (problems.length > 0) throw new Error(`The cue can't be played. ${problems.join('. ')}.`)
      const before = cue
      cue = next
      direction = before?.id === next.id ? pruneDirection(next, direction) : NO_DIRECTION
      for (const id of [...lanes.keys()]) if (!next.stems.some((stem) => stem.id === id)) lanes.delete(id)
      const sameTime = before?.id === next.id && before.bpm === next.bpm && before.beatsPerBar === next.beatsPerBar
      if (startTime !== null && !sameTime) {
        stopVoices()
        begin()
      } else {
        const time = now()
        follow(() => ({ at: time, fade: EDIT_FADE }))
        syncVoices()
      }
      notify()
    },

    start() {
      if (disposed) throw new Error('The engine is disposed')
      if (!cue) throw new Error('Set a cue first')
      if (startTime !== null) return
      // Not for an offline context, which its owner starts. Until it resumes its time stands still, so everything can be scheduled already.
      if ('close' in context && context.state === 'suspended') void (context as AudioContext).resume()
      begin()
      notify()
    },

    stop() {
      if (startTime === null) return
      stopVoices()
      startTime = null
      resetLanes()
      notify()
    },

    send(event, id) {
      if (!cue) return []
      const playing = cue
      const result = direct(playing, direction, event, id)
      direction = result.direction
      if (result.rules.length === 0) return []
      const rules = [...result.rules].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
      const first = rules[0] as Rule
      const mentions = (rule: Rule, stem: string) =>
        Object.hasOwn(playing.states.find((state) => state.id === rule.state)?.mix ?? {}, stem)
      const time = now()
      const changes = follow(
        (stem) => {
          const rule = rules.find((one) => mentions(one, stem)) ?? first
          const at = rule.quantize === 'now' ? time : nextBoundary(playing, startTime ?? time, time + LEAD, rule.quantize)
          return { at, fade: rule.fade }
        },
        (stem) => rules.some((rule) => mentions(rule, stem)),
      )
      notify()
      return changes
    },

    reset() {
      direction = NO_DIRECTION
      const time = now()
      follow(() => ({ at: time, fade: EDIT_FADE }))
      notify()
    },

    setVolume(volume) {
      master.gain.setTargetAtTime(Math.max(0, volume), now(), SMOOTHING)
    },

    snapshot() {
      const time = now()
      const stems = new Map<string, StemSnapshot>()
      for (const stem of cue?.stems ?? []) {
        const lane = settle(lanes.get(stem.id) ?? steadyLane(0), time)
        const { pending } = lane
        stems.set(stem.id, { value: laneValue(lane, time), target: laneTarget(lane), pending, loaded: audio.has(stem.assetId) })
      }
      return {
        playing: startTime !== null,
        time,
        position: cue && startTime !== null ? positionAt(cue, startTime, heardTime()) : null,
        stems,
        states: cue ? activeStates(cue, direction).map((state) => state.id) : [],
      }
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },

    dispose() {
      if (disposed) return
      disposed = true
      stopVoices()
      startTime = null
      listeners.clear()
      audio.clear()
      if (options.context) master.disconnect()
      else void (context as AudioContext).close()
    },
  }
}
