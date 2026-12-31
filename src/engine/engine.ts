import {
  activeFilters, DEFAULT_ECHO, DEFAULT_REVERB, echoDamping, echoRepeats, FILTER_Q, reverbImpulse, type FilterKind,
} from '../effects/effects.ts'
import { barGate, concerns, playedStems, resolvePlayed, type PlayedStem } from '../model/composition.ts'
import { activeStates, direct, NO_DIRECTION, pruneDirection, resolveMix, resolveSection, type Direction } from '../model/director.ts'
import type { Cue, Rule, Stem } from '../model/types.ts'
import { validateCue } from '../model/validate.ts'
import { barSeconds, barStart, beatSeconds, fitLength, nextBoundary, positionAt, type Position } from './clock.ts'
import { automation, laneDone, laneTarget, laneValue, retarget, settle, steadyLane, type Lane, type Pending } from './lane.ts'

/** From start() to the first sound, so that every stem is ready by then. */
const START_DELAY = 0.1
/** A boundary closer than this is too late to schedule for: the next one is used. */
const LEAD = 0.01
/** The shortest fade. A jump in volume clicks. */
const MIN_FADE = 0.01
/** The fade in where the music starts in the middle. Short, so that a beat there keeps its attack. */
const SEEK_FADE = 0.003
/** Before the end of a range, a stem fades to what comes just before the start of it. */
const SEAM = 0.005
/** The time constant for volumes that move outside the lanes. */
const SMOOTHING = 0.005
/** The same for the frequencies of filters. */
const FILTER_SMOOTHING = 0.02
/** Samples a second for the volume of a track over its bars. Every browser has this rate, and it takes little memory. */
const GATE_RATE = 8000
/** The fade after an edit of the cue. */
const EDIT_FADE = 0.05

/** A part of the loop, in beats from its start. `to` is where it ends. */
export interface BeatRange {
  from: number
  to: number
}

type EffectKind = 'echo' | 'reverb'
const EFFECTS: readonly EffectKind[] = ['echo', 'reverb']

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

/** A change of one stem, by itself or in a composition. `at` is in the context's time. */
export interface StemChange {
  stem: string
  to: number
  at: number
}

/** What an event leads to. */
export interface Changes {
  stems: StemChange[]
  /** Another section, or null when it stays the same. `to` is null when no section is to play. */
  section: { to: string | null; at: number } | null
}

export interface StemSnapshot {
  /** The volume the states and the fades between sections give it now, before the stem's own volume. In a composition too. */
  value: number
  /** Where that is going. */
  target: number
  /** A change that has not begun yet. */
  pending: Pending | null
  /** Whether its audio is there. For a composition: that of every stem it plays. */
  loaded: boolean
  /** Whether it is silent only because a composition gives it nothing to play in this bar. */
  resting: boolean
}

export interface EngineSnapshot {
  playing: boolean
  /** The context's time now. */
  time: number
  /** In the loop of the section, or of the cue when no section plays. Null when not playing. In a range, `loop` stays 0. */
  position: Position | null
  /** The length of that loop, also when not playing. */
  bars: number
  /** The id of the section that plays, or null. */
  section: string | null
  /** A section change that has not begun yet. */
  nextSection: { to: string | null; at: number } | null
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
  /** Goes to a beat of the loop, counted from 0. While stopped, start() begins there, and each time after that too. */
  seek(beat: number): void
  /**
   * Plays only a part of the loop, again and again, or all of it with null. Each stem repeats that part of its own audio. It is
   * for editing: while it is set, changes wait for beats and bars counted from its start. Another cue forgets it, and the seek.
   */
  setRange(range: BeatRange | null): void
  /** What the events led to is kept, also of events sent while stopped. reset() forgets it. */
  stop(): void
  /** Something happened in the game, such as send('enter', 'crypt'). Returns the changes it leads to. */
  send(event: string, id?: string): Changes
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
  /** Only those that take something away. */
  filters: Map<FilterKind, BiquadFilterNode>
  /** Follows the lane. */
  fader: GainNode
  /** The stem's own volume. */
  trim: GainNode
  /** How much of it goes into each effect it uses. */
  sends: Map<EffectKind, GainNode>
  /** Opens and closes it for the bars of a composition. */
  gate: AudioBufferSourceNode | null
  /** What the gate was made for. */
  bars: string
}

/** An effect that stems share. It comes after every fade, so what it still repeats dies away by itself. */
interface Effect {
  entry: GainNode
  out: GainNode
  /** What it was built for. */
  settings: string
}

/** Stems that started together: those of one section, or those that belong to none. */
interface Part {
  section: string | null
  /** The time its loops count from. Always the start of a bar, so that every part shares its beats. */
  origin: number
  /** When it starts to sound. */
  begin: number
  gain: GainNode
  lane: Lane
  /** Into the effects, with the same lane. */
  sends: Map<EffectKind, GainNode>
  voices: Map<string, Voice>
}

/** What is going on while the music plays. */
interface Playback {
  /** The time its beats count from. */
  start: number
  /** When the first sound was to be heard. */
  begin: number
  /** The stems without a section. */
  base: Part
  current: Part | null
  /** The section change that waits. Its part is scheduled already. */
  change: { to: string | null; part: Part | null; at: number } | null
  /** Sections that are fading out. */
  ending: Part[]
}

export function createEngine(options: EngineOptions = {}): Engine {
  const context = options.context ?? new AudioContext()
  const master = context.createGain()
  master.gain.value = options.volume ?? 0.8
  master.connect(options.destination ?? context.destination)

  const audio = new Map<string, AudioBuffer>()
  /** Counts up per asset, so that slow loading can't overwrite what came later. */
  const versions = new Map<string, number>()
  const lanes = new Map<string, Lane>()
  const listeners = new Set<() => void>()
  let cue: Cue | null = null
  /** The sounds of the cue: its stems, and the tracks of its compositions. The lanes and voices go by their ids. */
  let played: PlayedStem[] = []
  let direction: Direction = NO_DIRECTION
  let playback: Playback | null = null
  /** Where start() begins, in beats. */
  let startBeat = 0
  let range: BeatRange | null = null
  /** Only those that a stem uses, and only while the music plays. */
  let effects = new Map<EffectKind, Effect>()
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

  function applyLane({ gain }: GainNode, lane: Lane, time: number) {
    gain.cancelScheduledValues(time)
    for (const step of automation(lane, time)) {
      if (step.kind === 'set') gain.setValueAtTime(step.value, step.time)
      else gain.linearRampToValueAtTime(step.value, step.time)
    }
  }

  function allParts(): Part[] {
    if (!playback) return []
    const { base, current, change, ending } = playback
    return [base, current, change?.part, ...ending].filter((part) => part !== null && part !== undefined)
  }

  /** Runs in the context's own time, once everything until then has been played. */
  function after(time: number, run: () => void) {
    const silence = context.createBufferSource()
    silence.buffer = context.createBuffer(1, 1, context.sampleRate)
    silence.loop = true
    silence.connect(master)
    silence.onended = () => {
      silence.disconnect()
      run()
    }
    silence.start(now())
    silence.stop(time)
  }

  const effectSettings = (playing: Cue, kind: EffectKind) =>
    kind === 'echo' ? JSON.stringify([playing.echo ?? DEFAULT_ECHO, playing.bpm]) : JSON.stringify(playing.reverb ?? DEFAULT_REVERB)

  /** Puts the effect itself between its entry and a new way out. */
  function buildEffect(playing: Cue, kind: EffectKind, entry: GainNode): Effect {
    const out = context.createGain()
    out.connect(master)
    if (kind === 'echo') {
      const { beats, repeat } = playing.echo ?? DEFAULT_ECHO
      const seconds = beats * beatSeconds(playing)
      const keep = echoDamping(context.sampleRate)
      // One delay after the other, and not one that feeds itself: browsers may add a little to every round of that.
      let from: AudioNode = entry
      for (let n = echoRepeats(repeat); n > 0; n--) {
        const delay = context.createDelay(seconds + 1)
        delay.delayTime.value = seconds
        from.connect(delay).connect(out)
        if (n === 1) break
        const next = context.createGain()
        next.gain.value = repeat
        delay.connect(context.createIIRFilter([1 - keep], [1, -keep])).connect(next)
        from = next
      }
    } else {
      const [left, right] = reverbImpulse(context.sampleRate, (playing.reverb ?? DEFAULT_REVERB).seconds)
      const impulse = context.createBuffer(2, left.length, context.sampleRate)
      impulse.getChannelData(0).set(left)
      impulse.getChannelData(1).set(right)
      const room = context.createConvolver()
      room.normalize = false
      room.buffer = impulse
      entry.connect(room).connect(out)
    }
    return { entry, out, settings: effectSettings(playing, kind) }
  }

  function endEffect({ out }: Effect) {
    const time = now()
    out.gain.setValueAtTime(1, time)
    out.gain.setTargetAtTime(0, time, SMOOTHING)
    after(time + SMOOTHING * 7, () => out.disconnect())
  }

  function effectEntry(playing: Cue, kind: EffectKind): GainNode {
    const known = effects.get(kind)
    if (known) return known.entry
    const entry = context.createGain()
    if (kind === 'reverb') {
      // A room hears one sound, and gives back two sides.
      entry.channelCount = 1
      entry.channelCountMode = 'explicit'
    }
    effects.set(kind, buildEffect(playing, kind, entry))
    return entry
  }

  /** After an edit: effects with other settings are built anew. */
  function syncEffects(playing: Cue) {
    for (const [kind, effect] of effects) {
      if (effect.settings === effectSettings(playing, kind)) continue
      effect.entry.disconnect()
      endEffect(effect)
      effects.set(kind, buildEffect(playing, kind, effect.entry))
    }
  }

  /** Gives a voice as much of each effect as its stem asks for. */
  function syncSends(playing: Cue, stem: PlayedStem, part: Part, voice: Voice, isNew: boolean) {
    for (const kind of EFFECTS) {
      const amount = stem[kind] ?? 0
      let send = voice.sends.get(kind)
      if (!send) {
        if (amount === 0) continue
        let bus = part.sends.get(kind)
        if (!bus) {
          bus = context.createGain()
          bus.connect(effectEntry(playing, kind))
          applyLane(bus, part.lane, now())
          part.sends.set(kind, bus)
        }
        send = context.createGain()
        send.gain.value = isNew ? amount : 0
        voice.trim.connect(send).connect(bus)
        voice.sends.set(kind, send)
      }
      if (!isNew) send.gain.setTargetAtTime(amount, now(), SMOOTHING)
    }
  }

  /** A buffer that is at least as long as its loop: a loop end past the end of the audio would be ignored, and the stem would drift. */
  function atLeast(buffer: AudioBuffer, seconds: number): AudioBuffer {
    const frames = Math.ceil(seconds * buffer.sampleRate - 1e-3)
    if (buffer.length >= frames) return buffer
    const padded = context.createBuffer(buffer.numberOfChannels, frames, buffer.sampleRate)
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const data = buffer.getChannelData(channel)
      padded.copyToChannel(data, channel)
      // One sample less comes from rounding, not from a gap in the music.
      if (frames - buffer.length === 1) padded.copyToChannel(data.slice(0, 1), channel, buffer.length)
    }
    return padded
  }

  /**
   * The range of a stem as a loop of its own, so that it repeats without help from the page. The stem repeats every `own`
   * seconds, and starts anew every `whole`.
   */
  function cutRange(buffer: AudioBuffer, own: number, from: number, seconds: number, whole = own): AudioBuffer {
    const { sampleRate, numberOfChannels } = buffer
    const frames = Math.ceil(seconds * sampleRate - 1e-3)
    const [round, all, first, length] = [own * sampleRate, whole * sampleRate, from * sampleRate, seconds * sampleRate]
    const fade = Math.min(SEAM * sampleRate, length / 2)
    const cut = context.createBuffer(numberOfChannels, frames, sampleRate)
    for (let channel = 0; channel < numberOfChannels; channel++) {
      const data = buffer.getChannelData(channel)
      const read = (i: number) => {
        const at = Math.floor(((((first + i) % all) + all) % all) % round + 1e-3)
        // One sample less comes from rounding, not from a gap in the music.
        return data[at] ?? (at === data.length ? (data[0] ?? 0) : 0)
      }
      const out = new Float32Array(frames)
      for (let i = 0; i < frames; i++) {
        const share = Math.max(0, 1 - (length - i) / fade)
        out[i] = share > 0 ? read(i) * (1 - share) + read(i - length) * share : read(i)
      }
      cut.copyToChannel(out, channel)
    }
    return cut
  }

  const barsKey = ({ track }: PlayedStem) => (track && track.bars.length < track.of ? JSON.stringify([track.bars, track.of]) : '')

  /** A loop that is 1 in the bars of a track and 0 in the others. Null when it is heard in all of them. */
  function makeGate(playing: Cue, stem: PlayedStem): AudioBufferSourceNode | null {
    const { track } = stem
    if (!track || barsKey(stem) === '') return null
    const [bar, beat] = [barSeconds(playing), beatSeconds(playing)]
    const seconds = range ? (range.to - range.from) * beat : track.of * bar
    const levels = barGate(track, bar, GATE_RATE, range ? range.from * beat : 0, seconds)
    const gate = context.createBufferSource()
    gate.buffer = context.createBuffer(1, levels.length, GATE_RATE)
    gate.buffer.copyToChannel(levels, 0)
    gate.loop = true
    gate.loopStart = 0
    gate.loopEnd = seconds
    return gate
  }

  function startVoice(playing: Cue, stem: PlayedStem, part: Part) {
    const buffer = audio.get(stem.assetId)
    if (!buffer) return
    const { seconds: own, bars: ownBars } = fitLength(playing, buffer.duration)
    const beat = beatSeconds(playing)
    // A composition starts its stems anew each time around. For one that fits into it, that is the same as going on.
    const isOdd = stem.track !== undefined && stem.track.of % ownBars !== 0
    const whole = isOdd && stem.track ? stem.track.of * barSeconds(playing) : own
    const seconds = range ? (range.to - range.from) * beat : whole
    const fader = context.createGain()
    const trim = context.createGain()
    const source = context.createBufferSource()
    source.buffer = range || isOdd ? cutRange(buffer, own, range ? range.from * beat : 0, seconds, whole) : atLeast(buffer, seconds)
    source.loop = true
    source.loopStart = 0
    source.loopEnd = seconds
    const filters = new Map<FilterKind, BiquadFilterNode>()
    let last: AudioNode = source
    for (const [kind, hertz] of activeFilters(stem)) {
      const filter = context.createBiquadFilter()
      filter.type = kind === 'lowCut' ? 'highpass' : 'lowpass'
      filter.frequency.value = hertz
      filter.Q.value = FILTER_Q
      last = last.connect(filter)
      filters.set(kind, filter)
    }
    const gate = makeGate(playing, stem)
    if (gate) {
      const door = context.createGain()
      door.gain.value = 0
      gate.connect(door.gain)
      last = last.connect(door)
    }
    last.connect(fader).connect(trim).connect(part.gain)

    // Together with its part. One that comes later begins as far into its loop as if it had been there all along.
    const time = now()
    const at = Math.max(part.begin, toFrame(time + LEAD))
    const into = (loop: number) => Math.max(0, toFrame((at - part.origin) % loop))
    source.start(at, into(seconds))
    gate?.start(at, into(gate.loopEnd))
    const voice: Voice = { assetId: stem.assetId, source, filters, fader, trim, sends: new Map(), gate, bars: barsKey(stem) }
    part.voices.set(stem.id, voice)
    syncSends(playing, stem, part, voice, true)
    if (at === part.begin) trim.gain.value = stem.volume
    else {
      trim.gain.setValueAtTime(0, time)
      trim.gain.setTargetAtTime(stem.volume, at, SMOOTHING)
    }
    applyLane(fader, lanes.get(stem.id) ?? steadyLane(0), time)
  }

  function openPart(playing: Cue, section: string | null, origin: number, at: number, lane: Lane): Part {
    const gain = context.createGain()
    gain.connect(master)
    const part: Part = { section, origin, begin: toFrame(at), gain, lane, sends: new Map(), voices: new Map() }
    applyLane(gain, lane, now())
    for (const stem of played) if ((stem.section ?? null) === section) startVoice(playing, stem, part)
    return part
  }

  function stopVoice(part: Part, id: string) {
    const voice = part.voices.get(id)
    if (!voice) return
    part.voices.delete(id)
    // A short fade first, as this can be in the middle of a sound.
    const time = now()
    const { gain } = voice.trim
    gain.cancelScheduledValues(time)
    gain.setTargetAtTime(0, time, SMOOTHING)
    voice.source.onended = () => {
      voice.trim.disconnect()
      for (const send of voice.sends.values()) send.disconnect()
    }
    voice.source.stop(time + SMOOTHING * 7)
    voice.gate?.stop(time + SMOOTHING * 7)
  }

  /** Ends a part that can't be heard, because it has faded out or never began. */
  function dropPart(part: Part) {
    part.gain.disconnect()
    for (const send of part.sends.values()) send.disconnect()
    for (const { source, gate } of part.voices.values()) {
      source.stop()
      gate?.stop()
    }
  }

  function stopParts() {
    for (const part of allParts()) for (const id of [...part.voices.keys()]) stopVoice(part, id)
    for (const effect of effects.values()) endEffect(effect)
    effects = new Map()
  }

  /** Makes the section change the current one once its time has come, and clears away what has faded out. */
  function tidy(time: number) {
    if (!playback) return
    const { change, current } = playback
    if (change && change.at <= time) {
      if (current) playback.ending.push(current)
      playback.current = change.part
      playback.change = null
    }
    const isOver = (part: Part) => laneDone(settle(part.lane, time), time)
    playback.ending.filter(isOver).forEach(dropPart)
    playback.ending = playback.ending.filter((part) => !isOver(part))
  }

  function fadePart(part: Part, to: number, time: number, at: number, fade: number) {
    part.lane = retarget(part.lane, to, time, at, fade)
    for (const gain of [part.gain, ...part.sends.values()]) applyLane(gain, part.lane, time)
  }

  /** Goes to another section at the time `at`, instead of any change still waiting. */
  function switchSection(playing: Cue, active: Playback, to: string | null, time: number, at: number, fade: number) {
    const { current } = active
    if (active.change?.part) dropPart(active.change.part)
    active.change = null
    if (to === (current?.section ?? null)) {
      // It was about to leave. Now it stays.
      if (current) fadePart(current, 1, time, time, fade)
      return
    }
    if (current) fadePart(current, 0, time, at, fade)
    const lane = retarget(steadyLane(0), 1, time, at, fade)
    active.change = { to, at, part: to === null ? null : openPart(playing, to, barStart(playing, active.start, at), at, lane) }
    tidy(time)
  }

  /** Ends the voices that an edit has left without a place. */
  function endStrayVoices() {
    const stems = new Map(played.map((stem) => [stem.id, stem]))
    for (const part of allParts()) {
      for (const [id, voice] of part.voices) {
        const stem = stems.get(id)
        const fits = stem && stem.assetId === voice.assetId && (stem.section ?? null) === part.section
        if (!fits || !audio.has(voice.assetId)) stopVoice(part, id)
      }
    }
  }

  /** Starts the voices that are missing, and gives all of them their stem's volume. */
  function syncVoices() {
    if (!cue) return
    syncEffects(cue)
    for (const part of allParts()) {
      for (const stem of played) {
        if ((stem.section ?? null) !== part.section) continue
        const filters = activeFilters(stem)
        let voice = part.voices.get(stem.id)
        const isSame = voice?.filters.size === filters.length && filters.every(([kind]) => voice?.filters.has(kind)) && voice.bars === barsKey(stem)
        if (voice && !isSame) {
          // With other filters or bars it needs another chain. The old voice fades out under the new one.
          stopVoice(part, stem.id)
          voice = undefined
        }
        for (const [kind, hertz] of filters) voice?.filters.get(kind)?.frequency.setTargetAtTime(hertz, now(), FILTER_SMOOTHING)
        if (!voice) startVoice(cue, stem, part)
        else {
          voice.trim.gain.setTargetAtTime(stem.volume, now(), SMOOTHING)
          syncSends(cue, stem, part, voice, false)
        }
      }
    }
  }

  /** Lanes for the stems of the cue, at what the states ask for now. */
  function resetLanes() {
    lanes.clear()
    if (cue) for (const [id, volume] of wantedVolumes(cue)) lanes.set(id, steadyLane(volume))
  }

  /** What the states ask for: of every sound, and of the compositions as a whole, which have no voice but are shown. */
  function wantedVolumes(playing: Cue): Map<string, number> {
    const mix = resolveMix(playing, direction)
    const whole = playing.stems.filter(({ composition }) => composition).map(({ id }) => [id, mix.get(id) ?? 0] as const)
    return new Map([...whole, ...resolvePlayed(playing, played, direction)])
  }

  /** The sounds that play a stem: the stem by itself, and the tracks of compositions. */
  const soundsOf = (id: string) => played.filter((one) => (one.track?.stem ?? one.id) === id)

  /**
   * Sends the section and every stem to what the states now ask for. What is on its way there already is left alone,
   * unless `mayHurry` lets it get there sooner. Both functions get a stem, or null for the section.
   */
  function follow(
    timing: (stem: string | null) => { at: number; fade: number },
    mayHurry: (stem: string | null) => boolean = () => false,
  ): Changes {
    const changes: Changes = { stems: [], section: null }
    if (!cue) return changes
    const time = now()
    // One that is only handed over, from itself to a composition or back, doesn't change.
    const loudest = (id: string) => Math.max(0, ...soundsOf(id).map((one) => laneTarget(lanes.get(one.id) ?? steadyLane(0))))
    const shared = new Map(played.flatMap(({ track }) => (track ? [[track.stem, loudest(track.stem)] as const] : [])))
    for (const [id, to] of wantedVolumes(cue)) {
      const before = settle(lanes.get(id) ?? steadyLane(0), time)
      if (laneTarget(before) === to && !(before.pending && mayHurry(id))) continue
      const { at, fade } = timing(id)
      const after = playback ? retarget(before, to, time, at, Math.max(MIN_FADE, fade)) : steadyLane(to)
      lanes.set(id, after)
      if (laneTarget(before) === to && after.pending?.at === before.pending?.at) continue
      for (const part of allParts()) {
        const voice = part.voices.get(id)
        if (voice) applyLane(voice.fader, after, time)
      }
      // A cancelled change takes effect at once.
      changes.stems.push({ stem: played.find((one) => one.id === id)?.track?.stem ?? id, to, at: after.pending?.at ?? time })
    }
    changes.stems = changes.stems.flatMap((change, i, all) => {
      const before = shared.get(change.stem)
      if (before === undefined) return [change]
      const to = loudest(change.stem)
      return to === before || all.findIndex(({ stem }) => stem === change.stem) < i ? [] : [{ ...change, to }]
    })
    if (!playback) return changes

    const to = resolveSection(cue, direction)
    const { change, current } = playback
    const heading = change ? change.to : (current?.section ?? null)
    if (to === heading && !(change && mayHurry(null))) return changes
    const { at, fade } = timing(null)
    if (to === heading && change && at >= change.at) return changes
    const stays = to === (current?.section ?? null)
    switchSection(cue, playback, to, time, at, Math.max(MIN_FADE, fade))
    changes.section = { to, at: stays ? time : at }
    return changes
  }

  function begin(beat = startBeat) {
    if (!cue) return
    const time = now()
    const at = toFrame(time + START_DELAY)
    const first = range && (beat < range.from || beat >= range.to) ? range.from : beat
    const start = at - (first - (range?.from ?? 0)) * beatSeconds(cue)
    resetLanes()
    const section = resolveSection(cue, direction)
    const open = (id: string | null) => openPart(cue as Cue, id, start, at, first === 0 ? steadyLane(1) : retarget(steadyLane(0), 1, time, at, SEEK_FADE))
    playback = { start, begin: at, base: open(null), current: section === null ? null : open(section), change: null, ending: [] }
  }

  /** Goes on from another beat, or with another range. */
  function restart(beat: number) {
    stopParts()
    begin(beat)
  }

  /** The loop that plays now. */
  function currentLoop(playing: Cue, active: Playback) {
    const section = playing.sections?.find(({ id }) => id === active.current?.section)
    const { bpm, beatsPerBar } = playing
    return { grid: { bpm, beatsPerBar, bars: section?.bars ?? playing.bars }, origin: active.current?.origin ?? active.start }
  }

  function positionNow(playing: Cue, active: Playback): Position {
    const { grid, origin } = currentLoop(playing, active)
    const time = Math.max(heardTime(), active.begin)
    if (!range) return positionAt(grid, origin, time)
    const beat = beatSeconds(grid)
    const into = (Math.max(0, time - origin) / beat) % (range.to - range.from)
    return { ...positionAt(grid, 0, (range.from + into) * beat), loop: 0 }
  }

  /** Whether a track has nothing to play in the bar that is heard now. */
  function isResting(playing: Cue, active: Playback, { track, section }: PlayedStem): boolean {
    if (!track) return false
    const origin = section !== undefined && active.current?.section === section ? active.current.origin : active.start
    const beats = Math.max(0, Math.max(heardTime(), active.begin) - origin) / beatSeconds(playing)
    const beat = range ? range.from + (beats % (range.to - range.from)) : beats
    return !track.bars.includes(Math.floor(beat / playing.beatsPerBar + 1e-6) % track.of)
  }

  function stemSnapshot(playing: Cue, stem: Stem, time: number): StemSnapshot {
    if (stem.composition) {
      const loaded = played.every((one) => one.track?.composition !== stem.id || audio.has(one.assetId))
      return { ...soundSnapshot(stem, time), loaded, resting: false }
    }
    // By itself or in a composition: what is heard, or will be.
    const sounds = soundsOf(stem.id).map((one) => ({ one, ...soundSnapshot(one, time) }))
    const value = Math.max(0, ...sounds.map((sound) => sound.value))
    const target = Math.max(0, ...sounds.map((sound) => sound.target))
    const deciding = sounds.find((sound) => (target > 0 ? sound.target === target : sound.value === value))
    const isSteady = value === target && sounds.length > 1
    const heard = sounds.filter((sound) => sound.value > 0 || sound.target > 0)
    return {
      value,
      target,
      pending: isSteady ? null : (deciding?.pending ?? null),
      loaded: stem.assetId !== undefined && audio.has(stem.assetId),
      resting: playback !== null && heard.length > 0 && heard.every(({ one }) => isResting(playing, playback as Playback, one)),
    }
  }

  function soundSnapshot({ id, section }: Pick<Stem, 'id' | 'section'>, time: number): Pick<StemSnapshot, 'value' | 'target' | 'pending'> {
    const lane = settle(lanes.get(id) ?? steadyLane(0), time)
    const own = { value: laneValue(lane, time), target: laneTarget(lane), pending: lane.pending }
    if (section === undefined) return own
    if (!playback) return cue && resolveSection(cue, direction) === section ? own : { ...own, value: 0, target: 0 }
    const { current, change } = playback
    const heard = allParts().filter((part) => part.section === section).map((part) => laneValue(part.lane, time))
    const isNow = current?.section === section
    const target = (change ? change.to === section : isNow) ? own.target : 0
    const moves = change && (change.to === section) !== isNow
    return {
      value: own.value * Math.min(1, heard.reduce((sum, value) => sum + value, 0)),
      target,
      pending: moves ? { to: target, at: change.at, duration: 0 } : isNow ? own.pending : null,
    }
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
        for (const part of allParts()) {
          for (const [id, voice] of part.voices) if (voice.assetId === assetId) stopVoice(part, id)
        }
        audio.set(assetId, buffer)
        syncVoices()
        notify()
      }
      return { duration: buffer.duration, channels: buffer.numberOfChannels, sampleRate: buffer.sampleRate }
    },

    removeAudio(assetId) {
      bumpVersion(assetId)
      if (!audio.delete(assetId)) return
      endStrayVoices()
      notify()
    },

    setCue(next) {
      const problems = validateCue(next)
      if (problems.length > 0) throw new Error(`The cue can't be played. ${problems.join('. ')}.`)
      const before = cue
      cue = next
      played = playedStems(next)
      if (before?.id !== next.id) {
        startBeat = 0
        range = null
      }
      direction = before?.id === next.id ? pruneDirection(next, direction) : NO_DIRECTION
      for (const id of [...lanes.keys()]) if (![...next.stems, ...played].some((stem) => stem.id === id)) lanes.delete(id)
      const sameTime = before?.id === next.id && before.bpm === next.bpm && before.beatsPerBar === next.beatsPerBar
      tidy(now())
      if (playback && !sameTime) {
        stopParts()
        begin()
      } else {
        const time = now()
        endStrayVoices()
        follow(() => ({ at: time, fade: EDIT_FADE }))
        syncVoices()
      }
      notify()
    },

    start() {
      if (disposed) throw new Error('The engine is disposed')
      if (!cue) throw new Error('Set a cue first')
      if (playback) return
      // Not for an offline context, which its owner starts. Until it resumes its time stands still, so everything can be scheduled already.
      if ('close' in context && context.state === 'suspended') void (context as AudioContext).resume()
      begin()
      notify()
    },

    seek(beat) {
      if (!(Number.isFinite(beat) && beat >= 0)) throw new Error('A beat to go to must be 0 or more')
      startBeat = beat
      if (playback) restart(beat)
      notify()
    },

    setRange(next) {
      if (next && !(Number.isFinite(next.to) && next.from >= 0 && next.to > next.from)) throw new Error('A range must end after its start')
      if (next?.from === range?.from && next?.to === range?.to) return
      const position = cue && playback ? positionNow(cue, playback) : null
      range = next && { from: next.from, to: next.to }
      if (cue && position) restart(position.bar * cue.beatsPerBar + position.beat + position.phase)
      notify()
    },

    stop() {
      if (!playback) return
      stopParts()
      playback = null
      resetLanes()
      notify()
    },

    send(event, id) {
      const nothing: Changes = { stems: [], section: null }
      if (!cue) return nothing
      const playing = cue
      const time = now()
      tidy(time)
      const result = direct(playing, direction, event, id)
      direction = result.direction
      if (result.rules.length === 0) return nothing
      const rules = [...result.rules].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
      const first = rules[0] as Rule
      const mentions = (rule: Rule, stem: string | null) => {
        const state = playing.states.find(({ id }) => id === rule.state)
        if (stem === null) return state?.section !== undefined
        const sound = played.find((one) => one.id === stem)
        return sound ? concerns(playing, rule, sound) : Object.hasOwn(state?.mix ?? {}, stem)
      }
      const changes = follow(
        (stem) => {
          const rule = rules.find((one) => mentions(one, stem)) ?? first
          if (rule.quantize === 'now' || !playback) return { at: time, fade: rule.fade }
          const { grid, origin } = currentLoop(playing, playback)
          if (range) grid.bars = (range.to - range.from) / grid.beatsPerBar
          return { at: nextBoundary(grid, origin, time + LEAD, rule.quantize), fade: rule.fade }
        },
        (stem) => rules.some((rule) => mentions(rule, stem)),
      )
      notify()
      return changes
    },

    reset() {
      direction = NO_DIRECTION
      const time = now()
      tidy(time)
      follow(() => ({ at: time, fade: EDIT_FADE }))
      notify()
    },

    setVolume(volume) {
      master.gain.setTargetAtTime(Math.max(0, volume), now(), SMOOTHING)
    },

    snapshot() {
      const time = now()
      tidy(time)
      const stems = new Map<string, StemSnapshot>()
      for (const stem of cue?.stems ?? []) if (cue) stems.set(stem.id, stemSnapshot(cue, stem, time))
      const loop = cue && playback ? currentLoop(cue, playback) : null
      const change = playback?.change
      return {
        playing: playback !== null,
        time,
        position: cue && playback ? positionNow(cue, playback) : null,
        bars: loop?.grid.bars ?? cue?.bars ?? 1,
        section: playback?.current?.section ?? null,
        nextSection: change ? { to: change.to, at: change.at } : null,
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
      stopParts()
      playback = null
      listeners.clear()
      audio.clear()
      if (options.context) master.disconnect()
      else void (context as AudioContext).close()
    },
  }
}
