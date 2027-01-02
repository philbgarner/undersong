import { activeFilters, echoDamping, echoKey, echoRepeats, echoSeconds, FILTER_Q, reverbImpulse, roomKey, type FilterKind, type Stereo } from '../effects/effects.ts'
import { clickTrack } from '../effects/click.ts'
import { sliceLoop } from '../effects/slice.ts'
import { tailRing } from '../effects/tail.ts'
import { barGate, concerns, playedStems, resolvePlayed, ringBars, type PlayedStem } from '../model/arrangement.ts'
import { activeStates, direct, NO_DIRECTION, pruneDirection, resolveMix, resolveSection, type Direction } from '../model/director.ts'
import type { Cue, Echo, Reverb, Rule, Stem } from '../model/types.ts'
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
/** At least this long a loop with a tail fades where it is left in the middle: its tail can't be told from its notes there. */
const TAIL_FADE = 0.35
/** Closer than this to the end of its round, a loop is left there. */
const AT_END = 1e-3
/** The fade after an edit of the cue. */
const EDIT_FADE = 0.05

/** A part of the loop, in beats from its start. `to` is where it ends. */
export interface BeatRange {
  from: number
  to: number
}

/** What rings on is let in this much before the round it belongs to, so that none of it is lost. */
const RING_LEAD = 0.001
/** How loud a count-in is when there is no click otherwise. */
const COUNT_VOLUME = 0.5
/** Below this, nothing of a loop rings on past its end. */
const RING_LEAST = 1e-4
/** How many gates and rooms are kept to be used again. */
const KEPT_GATES = 12
const KEPT_ROOMS = 8

type Wanted = { kind: 'echo'; amount: number; settings: Echo } | { kind: 'reverb'; amount: number; settings: Reverb }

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

/** A change of one stem, by itself or in an arrangement. `at` is in the context's time. */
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
  /** The volume the states and the fades between sections give it now, before the stem's own volume. In an arrangement too. */
  value: number
  /** Where that is going. */
  target: number
  /** A change that has not begun yet. */
  pending: Pending | null
  /** Whether its audio is there. For an arrangement: that of every stem it plays. */
  loaded: boolean
  /** Whether it is silent only because an arrangement gives it nothing to play in this bar. */
  resting: boolean
}

export interface EngineSnapshot {
  playing: boolean
  /** The context's time now. */
  time: number
  /** In the loop of the section, or of the cue when no section plays. Null when not playing. In a range, `loop` stays 0. */
  position: Position | null
  /** Beats until the music begins, not always a whole number. Null when nothing is counted in: `position` waits meanwhile. */
  countIn: number | null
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
  /**
   * Gives it the audio of an asset, instead of what it had. Can be done while playing. `first` is the same loop as it sounds the
   * first time around, when nothing rings on into it from its own end: it is heard wherever the end of the loop wasn't played just before.
   * Without it, that is what the audio has after the bars of its stem.
   */
  setAudio(assetId: string, input: AudioInput, first?: AudioBuffer): Promise<AudioInfo>
  removeAudio(assetId: string): void
  /** Also for edits while playing: only a new BPM or bar length starts the music again. Throws on a cue that validateCue rejects. */
  setCue(cue: Cue): void
  /**
   * Call it from a click or key press the first time: browsers allow no sound before that. With `countIn`, so many beats of a click
   * come before the music. Going to another place, or another tempo, ends the count.
   */
  start(options?: { countIn?: number }): void
  /** How loud a click on every beat is, from 0, while the music plays. For playing along in an editor. Default 0: none. */
  setClick(volume: number): void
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
  /**
   * What is heard of a stem, by itself and in arrangements, or of a whole arrangement: a node to connect to an AnalyserNode, for a meter.
   * It has the stem's volume and its fades, but not the volume of everything, nor the echo and the reverb, which stems share. The same
   * node each time, also before the stem is there.
   */
  listen(stem: string): AudioNode
  snapshot(): EngineSnapshot
  /** Called after everything that changes what will be heard. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void
  dispose(): void
}

interface Voice {
  assetId: string
  /** The loop itself first. Then what rings on into it, and the gates of both. */
  sources: AudioBufferSourceNode[]
  /** Only those that take something away. */
  filters: Map<FilterKind, BiquadFilterNode>
  /** Follows the lane. */
  fader: GainNode
  /** The stem's own volume. */
  trim: GainNode
  /** How much of it goes into each effect it uses. */
  sends: Map<string, GainNode>
  /** The bars it was made for. */
  bars: string
  sound: Sound
  /** Lets through what rings on into it. */
  ringGain: GainNode | null
  /** What is to ring on after it, once it is left. */
  ringOut: RingOut | null
}

/** The tail of a loop that is left at its end. It plays once, whatever comes after it. */
interface RingOut {
  at: number
  source: AudioBufferSourceNode
  gain: GainNode
}

/** The audio of an asset. */
interface Loaded {
  /** As it sounds the first time around, if that is known. */
  buffer: AudioBuffer
  /** What rings on from its end, to be added to that. */
  ring: AudioBuffer | null
  /** They were given apart, so the buffer is exactly one round. Otherwise its tail comes after the loop. */
  isApart: boolean
  /** The tail as it was taken off last, for a loop of this many seconds. */
  cut?: { seconds: number; ring: AudioBuffer | null }
  /** The loops that stems cut out of it, by where and how long they are. */
  slices?: Map<string, Loaded>
}

/** Everything a voice plays, worked out before it is known when. */
interface Sound {
  loop: Round
  gate: Round | null
  ring: { loop: Round; gate: Round | null } | null
  /** How long its own loop is, and after how long it starts anew in any case. */
  own: number
  whole: number
}

/** A buffer that repeats after some seconds. */
interface Round {
  buffer: AudioBuffer
  seconds: number
}

/** An effect that stems share. It comes after every fade, so what it still repeats dies away by itself. */
interface Effect {
  entry: GainNode
  out: GainNode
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
  sends: Map<string, GainNode>
  /** To those who listen to a stem, with the same lane. */
  taps: Map<string, GainNode>
  voices: Map<string, Voice>
  /** When the first round of each stem is over, so that its end can ring on. */
  rings: Map<string, number>
}

/** What is going on while the music plays. */
interface Playback {
  /** The time its beats count from. */
  start: number
  /** When the first sound was to be heard. */
  begin: number
  /** How many beats were counted in. */
  countIn: number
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

  const audio = new Map<string, Loaded>()
  const gates = new Map<string, AudioBuffer>()
  const rooms = new Map<string, Stereo>()
  /** Counts up per asset, so that slow loading can't overwrite what came later. */
  const versions = new Map<string, number>()
  const lanes = new Map<string, Lane>()
  const listeners = new Set<() => void>()
  let cue: Cue | null = null
  /** The sounds of the cue: its stems, and the tracks of its arrangements. The lanes and voices go by their ids. */
  let played: PlayedStem[] = []
  let direction: Direction = NO_DIRECTION
  let playback: Playback | null = null
  /** Where start() begins, in beats. */
  let startBeat = 0
  let range: BeatRange | null = null
  /** By what they are set to. Only those that a stem uses, and only while the music plays. */
  let effects = new Map<string, Effect>()
  /** What `listen` has given out, by the id of the stem. */
  const taps = new Map<string, GainNode>()
  let ringOuts = new Set<RingOut>()
  let clickVolume = 0
  /** The clicks that sound or are to come: those of the count, and those of the music. */
  let clicks: { source: AudioBufferSourceNode; gain: GainNode; isCount: boolean }[] = []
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

  /** Something that takes a while to make, and is often asked for again. */
  function kept<T>(all: Map<string, T>, most: number, key: string, make: () => T): T {
    const known = all.get(key)
    if (known) return known
    const made = make()
    if (all.size >= most) all.delete(all.keys().next().value as string)
    all.set(key, made)
    return made
  }

  /** The effects a stem goes into, by what they are set to: stems that have one set alike share it. */
  function wantedEffects({ echoes, reverbs }: PlayedStem): Map<string, Wanted> {
    return new Map<string, Wanted>([
      ...echoes.map((settings) => [echoKey(settings), { kind: 'echo', amount: settings.amount, settings }] as const),
      ...reverbs.map((settings) => [roomKey(settings), { kind: 'reverb', amount: settings.amount, settings }] as const),
    ])
  }

  function buildEffect(playing: Cue, { kind, settings }: Wanted): Effect {
    const entry = context.createGain()
    const out = context.createGain()
    out.connect(master)
    if (kind === 'echo') {
      const { repeat } = settings
      const seconds = echoSeconds(settings, beatSeconds(playing))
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
      // A room hears one sound, and gives back two sides.
      entry.channelCount = 1
      entry.channelCountMode = 'explicit'
      const [left, right] = kept(rooms, KEPT_ROOMS, roomKey(settings), () => reverbImpulse(context.sampleRate, settings))
      const impulse = context.createBuffer(2, left.length, context.sampleRate)
      impulse.getChannelData(0).set(left)
      impulse.getChannelData(1).set(right)
      const room = context.createConvolver()
      room.normalize = false
      room.buffer = impulse
      entry.connect(room).connect(out)
    }
    return { entry, out }
  }

  function endEffect({ out }: Effect) {
    const time = now()
    out.gain.setValueAtTime(1, time)
    out.gain.setTargetAtTime(0, time, SMOOTHING)
    after(time + SMOOTHING * 7, () => out.disconnect())
  }

  function effectEntry(playing: Cue, key: string, wanted: Wanted): GainNode {
    const effect = effects.get(key) ?? buildEffect(playing, wanted)
    effects.set(key, effect)
    return effect.entry
  }

  /** After an edit: ends the effects that no stem of the cue uses any more. */
  function dropEffects() {
    const used = new Set(played.flatMap((stem) => [...wantedEffects(stem).keys()]))
    for (const [key, effect] of effects) {
      if (used.has(key)) continue
      endEffect(effect)
      effects.delete(key)
      for (const part of allParts()) {
        const bus = part.sends.get(key)
        part.sends.delete(key)
        if (bus) after(now() + SMOOTHING * 7, () => bus.disconnect())
      }
    }
  }

  /** Gives a voice as much of each effect as its stem asks for. */
  function syncSends(playing: Cue, stem: PlayedStem, part: Part, voice: Voice, isNew: boolean) {
    const wanted = wantedEffects(stem)
    for (const [key, send] of voice.sends) {
      if (wanted.has(key)) continue
      send.gain.setTargetAtTime(0, now(), SMOOTHING)
      voice.sends.delete(key)
      after(now() + SMOOTHING * 7, () => send.disconnect())
    }
    for (const [key, one] of wanted) {
      let send = voice.sends.get(key)
      if (!send) {
        let bus = part.sends.get(key)
        if (!bus) {
          bus = context.createGain()
          bus.connect(effectEntry(playing, key, one))
          applyLane(bus, part.lane, now())
          part.sends.set(key, bus)
        }
        send = context.createGain()
        send.gain.value = isNew ? one.amount : 0
        voice.trim.connect(send).connect(bus)
        voice.sends.set(key, send)
      }
      if (!isNew) send.gain.setTargetAtTime(one.amount, now(), SMOOTHING)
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

  const barsKey = ({ track, bars, from }: PlayedStem) => JSON.stringify([bars ?? 0, from ?? null, track && track.bars.length < track.of ? [track.bars, track.of] : 0])

  /** A loop that is 1 in some of its bars and 0 in the others. */
  function gateFor(playing: Cue, bars: readonly number[], of: number): Round {
    const [bar, beat] = [barSeconds(playing), beatSeconds(playing)]
    const [from, seconds] = range ? [range.from * beat, (range.to - range.from) * beat] : [0, of * bar]
    const buffer = kept(gates, KEPT_GATES, JSON.stringify([bars, of, bar, from, seconds]), () => {
      const levels = barGate({ bars, of }, bar, GATE_RATE, from, seconds)
      const gate = context.createBuffer(1, levels.length, GATE_RATE)
      gate.copyToChannel(levels, 0)
      return gate
    })
    return { buffer, seconds }
  }

  /** The bars in which what rings on from the end of the loop is to be heard, out of `of`. */
  function ringing({ beatsPerBar }: Cue, { track }: PlayedStem, own: number): { bars: number[]; of: number } {
    const period = track?.of ?? own
    const bars = ringBars(track?.bars ?? Array.from({ length: period }, (_, bar) => bar), period, own)
    if (!range) return { bars, of: period }
    const [from, to] = [range.from / beatsPerBar, range.to / beatsPerBar]
    const rounds = (to - from) / period
    if (Math.abs(rounds - Math.round(rounds)) < 1e-6) return { bars, of: period }
    // The range jumps back into the middle of a round, so the end of the loop doesn't come before that one.
    const of = Math.max(1, Math.ceil(to / period - 1e-6)) * period
    const whole = Math.floor(from / period + 1e-6) * period
    const start = whole + Math.floor((from - whole) / own + 1e-6) * own
    const all = Array.from({ length: of }, (_, bar) => bar)
    return { bars: all.filter((bar) => bars.includes(bar % period) && !(bar >= start && bar < Math.min(start + own, whole + period))), of }
  }

  /** What rings on from the end of a loop of this many seconds. */
  function ringOf(loaded: Loaded, seconds: number): AudioBuffer | null {
    if (loaded.isApart) return loaded.ring
    // A tempo that changes makes the loop longer or shorter.
    if (loaded.cut?.seconds === seconds) return loaded.cut.ring
    const { buffer } = loaded
    const rings = tailRing(Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel)), seconds * buffer.sampleRate)
    const ring = rings && context.createBuffer(rings.length, (rings[0] as Float32Array).length, buffer.sampleRate)
    rings?.forEach((data, channel) => ring?.copyToChannel(data as Float32Array<ArrayBuffer>, channel))
    loaded.cut = { seconds, ring }
    return ring
  }

  const sliceKey = (playing: Cue, { from, bars = 1 }: PlayedStem) => `${from}/${bars * barSeconds(playing)}`

  /** The audio of a stem: all of its asset, or the loop that is cut out of it. */
  function audioOf(playing: Cue, stem: PlayedStem): Loaded | undefined {
    const all = audio.get(stem.assetId)
    const { from, bars = 1 } = stem
    if (!all || from === undefined) return all
    const key = sliceKey(playing, stem)
    all.slices ??= new Map()
    const known = all.slices.get(key)
    if (known) return known
    const { buffer } = all
    const sides = sliceLoop(Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel)), buffer.sampleRate, from, bars * barSeconds(playing))
    const slice = context.createBuffer(sides.length, (sides[0] as Float32Array).length, buffer.sampleRate)
    sides.forEach((data, channel) => slice.copyToChannel(data, channel))
    const made: Loaded = { buffer: slice, ring: null, isApart: true }
    all.slices.set(key, made)
    return made
  }

  /** After an edit: forgets the loops that no stem has any more. */
  function dropSlices(playing: Cue) {
    const used = new Set(played.map((stem) => `${stem.assetId}\n${sliceKey(playing, stem)}`))
    for (const [id, { slices }] of audio) for (const key of [...(slices?.keys() ?? [])]) if (!used.has(`${id}\n${key}`)) slices?.delete(key)
  }

  function prepareSound(playing: Cue, stem: PlayedStem): Sound | null {
    const loaded = audioOf(playing, stem)
    if (!loaded) return null
    const beat = beatSeconds(playing)
    const { track } = stem
    const { seconds: own, bars, hasTail } = fitLength(playing, loaded.buffer.duration, loaded.isApart ? undefined : stem.bars)
    const tail = loaded.isApart || hasTail ? ringOf(loaded, own) : null
    // An arrangement starts its stems anew each time around. For one that fits into it, that is the same as going on.
    const isOdd = track !== undefined && track.of % bars !== 0
    const whole = isOdd ? track.of * barSeconds(playing) : own
    const seconds = range ? (range.to - range.from) * beat : whole
    const fit = (buffer: AudioBuffer): Round => ({
      buffer: range || isOdd ? cutRange(buffer, own, range ? range.from * beat : 0, seconds, whole) : atLeast(buffer, seconds), seconds,
    })
    const rings = tail ? ringing(playing, stem, bars) : { bars: [], of: 1 }
    return {
      own,
      whole,
      loop: fit(loaded.buffer),
      gate: track && track.bars.length < track.of ? gateFor(playing, track.bars, track.of) : null,
      ring: tail && rings.bars.length > 0
        ? { loop: fit(tail), gate: rings.bars.length < rings.of ? gateFor(playing, rings.bars, rings.of) : null }
        : null,
    }
  }

  /** When the round of a stem's own loop is over that is on at the time `at`. */
  function roundEnd(playing: Cue, { own, whole, loop: { seconds } }: Sound, origin: number, at: number): number {
    const from = range ? range.from * beatSeconds(playing) : 0
    // A little later, as a time just before the end is one that was rounded.
    const into = (Math.max(0, at - origin) + RING_LEAD) % seconds
    const inside = (from + into) % whole
    const next = Math.min(whole, (Math.floor(inside / own) + 1) * own)
    return at + RING_LEAD + Math.min(next - inside, seconds - into)
  }

  function filtersFor(stem: PlayedStem): [FilterKind, BiquadFilterNode][] {
    return activeFilters(stem).map(([kind, hertz]) => {
      const filter = context.createBiquadFilter()
      filter.type = kind === 'lowCut' ? 'highpass' : 'lowpass'
      filter.frequency.value = hertz
      filter.Q.value = FILTER_Q
      return [kind, filter]
    })
  }

  /** What a sound can be listened to by: its stem, and the arrangement that plays it. */
  const namesOf = ({ id, track }: PlayedStem) => (track ? [track.stem, track.arrangement] : [id])

  function connectTap(part: Part, voice: Voice, id: string) {
    let tap = part.taps.get(id)
    if (!tap) {
      tap = context.createGain()
      tap.connect(taps.get(id) as GainNode)
      applyLane(tap, part.lane, now())
      part.taps.set(id, tap)
    }
    voice.trim.connect(tap)
  }

  /** When a round of the stem's own loop ends. */
  function isRoundEnd({ own, whole }: Sound, origin: number, at: number): boolean {
    const inside = ((at - origin) % whole) % own
    return at - origin > AT_END && (inside < AT_END || own - inside < AT_END || whole - ((at - origin) % whole) < AT_END)
  }

  /** How long a stem fades that is left at the time `at`: longer where its tail would be cut off. */
  const leaveFade = (part: Part, { sound }: Voice, at: number, fade: number) =>
    sound.ring && !isRoundEnd(sound, part.origin, at) ? Math.max(fade, TAIL_FADE) : fade

  /** Takes back a tail that hasn't begun. One that has goes on. */
  function dropRingOut(voice: Voice) {
    const { ringOut } = voice
    voice.ringOut = null
    if (!ringOut || ringOut.at <= now()) return
    ringOuts.delete(ringOut)
    ringOut.source.stop()
    ringOut.gain.disconnect()
  }

  /** Lets its own end ring on into a voice from the time `from` on, and until it is left. */
  function openRing({ ringGain }: Voice, from: number, until = Infinity) {
    if (!ringGain) return
    const time = now()
    const { gain } = ringGain
    gain.cancelScheduledValues(time)
    gain.setValueAtTime(from > time ? 0 : 1, time)
    if (from > time && from < until) gain.setValueAtTime(1, from)
    if (until < Infinity) gain.setValueAtTime(0, until)
  }

  /**
   * A stem is left at the time `at`, when it has this volume. At the end of its loop its tail rings on by itself, over whatever comes
   * next, and no longer into the loop that fades.
   */
  function leave(playing: Cue, stem: PlayedStem, part: Part, voice: Voice, at: number, volume: number) {
    dropRingOut(voice)
    const { sound } = voice
    if (!sound.ring || range || volume <= 0 || !isRoundEnd(sound, part.origin, at)) return
    const { track } = stem
    const before = Math.floor((at - part.origin) / barSeconds(playing) - 0.5)
    if (track && !track.bars.includes(((before % track.of) + track.of) % track.of)) return
    openRing(voice, (part.rings.get(stem.id) ?? 0) - RING_LEAD, at)
    const source = context.createBufferSource()
    source.buffer = sound.ring.loop.buffer
    const gain = context.createGain()
    gain.gain.value = stem.volume * volume
    let last: AudioNode = source
    for (const [, filter] of filtersFor(stem)) last = last.connect(filter)
    last.connect(gain).connect(master)
    for (const id of namesOf(stem)) {
      const tap = taps.get(id)
      if (tap) gain.connect(tap)
    }
    const sends: GainNode[] = []
    for (const [key, wanted] of wantedEffects(stem)) {
      const send = context.createGain()
      send.gain.value = wanted.amount
      gain.connect(send).connect(effectEntry(playing, key, wanted))
      sends.push(send)
    }
    const ringOut: RingOut = { at, source, gain }
    source.onended = () => {
      gain.disconnect()
      for (const send of sends) send.disconnect()
      ringOuts.delete(ringOut)
    }
    source.start(at, 0, sound.own)
    voice.ringOut = ringOut
    ringOuts.add(ringOut)
  }

  /** The same for a stem whose own volume changes. One that was silent comes in without the tail of what nobody heard. */
  function shapeRing(playing: Cue, stem: PlayedStem, part: Part, voice: Voice, before: Lane, after: Lane) {
    const time = now()
    const { pending, ramp } = after
    if (!pending && laneTarget(after) > 0) {
      dropRingOut(voice)
      if (ramp.from === 0 && laneTarget(before) === 0) part.rings.set(stem.id, roundEnd(playing, voice.sound, part.origin, Math.max(time, ramp.start)))
      openRing(voice, (part.rings.get(stem.id) ?? 0) - RING_LEAD)
      return
    }
    if (!pending) return
    const volume = laneValue(before, pending.at)
    if (pending.to === 0) leave(playing, stem, part, voice, pending.at, volume * laneValue(part.lane, pending.at))
    else if (volume === 0) {
      dropRingOut(voice)
      part.rings.set(stem.id, roundEnd(playing, voice.sound, part.origin, pending.at))
      openRing(voice, (part.rings.get(stem.id) ?? 0) - RING_LEAD)
    }
  }

  function startVoice(playing: Cue, stem: PlayedStem, part: Part, sound = prepareSound(playing, stem)) {
    if (!sound) return
    const fader = context.createGain()
    const trim = context.createGain()
    const looped = ({ buffer, seconds }: Round) => {
      const source = context.createBufferSource()
      source.buffer = buffer
      source.loop = true
      source.loopStart = 0
      source.loopEnd = seconds
      return source
    }
    const source = looped(sound.loop)
    const sources = [source]
    const behind = (from: AudioNode, gate: Round | null): AudioNode => {
      if (!gate) return from
      const opener = looped(gate)
      sources.push(opener)
      const door = context.createGain()
      door.gain.value = 0
      opener.connect(door.gain)
      return from.connect(door)
    }
    let last: AudioNode = source
    let ringGain: GainNode | null = null
    if (sound.ring) {
      const both = context.createGain()
      const ring = looped(sound.ring.loop)
      sources.push(ring)
      ringGain = context.createGain()
      behind(ring, sound.ring.gate).connect(ringGain).connect(both)
      source.connect(both)
      last = both
    }
    const filters = new Map(filtersFor(stem))
    for (const filter of filters.values()) last = last.connect(filter)
    behind(last, sound.gate).connect(fader).connect(trim).connect(part.gain)

    // Together with its part. One that comes later begins as far into its loop as if it had been there all along.
    const time = now()
    const at = Math.max(part.begin, toFrame(time + LEAD))
    for (const one of sources) one.start(at, Math.max(0, toFrame((at - part.origin) % one.loopEnd)))
    // One that takes the place of another, as after an edit, goes on ringing.
    const ringsFrom = part.rings.get(stem.id) ?? roundEnd(playing, sound, part.origin, at)
    part.rings.set(stem.id, ringsFrom)
    if (ringGain && ringsFrom > at) {
      ringGain.gain.value = 0
      ringGain.gain.setValueAtTime(0, time)
      ringGain.gain.setValueAtTime(1, ringsFrom - RING_LEAD)
    }
    const voice: Voice = { assetId: stem.assetId, sources, filters, fader, trim, sends: new Map(), bars: barsKey(stem), sound, ringGain, ringOut: null }
    part.voices.set(stem.id, voice)
    syncSends(playing, stem, part, voice, true)
    for (const id of namesOf(stem)) if (taps.has(id)) connectTap(part, voice, id)
    if (at === part.begin) trim.gain.value = stem.volume
    else {
      trim.gain.setValueAtTime(0, time)
      trim.gain.setTargetAtTime(stem.volume, at, SMOOTHING)
    }
    applyLane(fader, lanes.get(stem.id) ?? steadyLane(0), time)
  }

  function openPart(playing: Cue, section: string | null, origin: number, at: number, lane: Lane, sounds?: ReadonlyMap<string, Sound | null>): Part {
    const gain = context.createGain()
    gain.connect(master)
    const part: Part = { section, origin, begin: toFrame(at), gain, lane, sends: new Map(), taps: new Map(), voices: new Map(), rings: new Map() }
    applyLane(gain, lane, now())
    for (const stem of played) if ((stem.section ?? null) === section) startVoice(playing, stem, part, sounds?.get(stem.id))
    return part
  }

  function stopVoice(part: Part, id: string) {
    const voice = part.voices.get(id)
    if (!voice) return
    part.voices.delete(id)
    dropRingOut(voice)
    // A short fade first, as this can be in the middle of a sound.
    const time = now()
    const { gain } = voice.trim
    gain.cancelScheduledValues(time)
    gain.setTargetAtTime(0, time, SMOOTHING)
    const [source] = voice.sources
    if (source) source.onended = () => {
      voice.trim.disconnect()
      for (const send of voice.sends.values()) send.disconnect()
    }
    for (const one of voice.sources) one.stop(time + SMOOTHING * 7)
  }

  /** Ends a part that can't be heard, because it has faded out or never began. */
  function dropPart(part: Part) {
    part.gain.disconnect()
    for (const node of [...part.sends.values(), ...part.taps.values()]) node.disconnect()
    for (const voice of part.voices.values()) {
      dropRingOut(voice)
      for (const source of voice.sources) source.stop()
    }
  }

  function stopParts() {
    stopClicks()
    for (const part of allParts()) for (const id of [...part.voices.keys()]) stopVoice(part, id)
    const time = now()
    for (const { at, source, gain } of ringOuts) {
      gain.gain.setTargetAtTime(0, time, SMOOTHING)
      source.stop(Math.max(at, time + SMOOTHING * 7))
    }
    ringOuts = new Set()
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
    for (const gain of [part.gain, ...part.sends.values(), ...part.taps.values()]) applyLane(gain, part.lane, time)
  }

  /** Goes to another section at the time `at`, instead of any change still waiting. */
  function switchSection(playing: Cue, active: Playback, to: string | null, time: number, at: number, fade: number, mayRing: boolean) {
    const { current } = active
    const voices = current ? played.flatMap((stem) => {
      const voice = current.voices.get(stem.id)
      return voice ? [{ stem, voice }] : []
    }) : []
    if (active.change?.part) dropPart(active.change.part)
    active.change = null
    if (to === (current?.section ?? null)) {
      // It was about to leave. Now it stays.
      if (!current) return
      for (const { stem, voice } of voices) {
        if (voice.ringOut && voice.ringOut.at > time) openRing(voice, (current.rings.get(stem.id) ?? 0) - RING_LEAD)
        dropRingOut(voice)
      }
      fadePart(current, 1, time, time, fade)
      return
    }
    if (current) {
      for (const { stem, voice } of voices) leave(playing, stem, current, voice, at, laneValue(lanes.get(stem.id) ?? steadyLane(0), at) * laneValue(current.lane, at))
      const isHeard = ({ stem }: { stem: PlayedStem }) => laneValue(lanes.get(stem.id) ?? steadyLane(0), at) > 0
      fadePart(current, 0, time, at, Math.max(fade, ...(mayRing ? voices.filter(isHeard).map(({ voice }) => leaveFade(current, voice, at, fade)) : [])))
    }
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
    dropEffects()
  }

  /** Lanes for the stems of the cue, at what the states ask for now. */
  function resetLanes() {
    lanes.clear()
    if (cue) for (const [id, volume] of wantedVolumes(cue)) lanes.set(id, steadyLane(volume))
  }

  /** What the states ask for: of every sound, and of the arrangements as a whole, which have no voice but are shown. */
  function wantedVolumes(playing: Cue): Map<string, number> {
    const mix = resolveMix(playing, direction)
    const whole = playing.stems.filter(({ arrangement }) => arrangement).map(({ id }) => [id, mix.get(id) ?? 0] as const)
    return new Map([...whole, ...resolvePlayed(playing, played, direction)])
  }

  /** The sounds that play a stem: the stem by itself, and the tracks of arrangements. */
  const soundsOf = (id: string) => played.filter((one) => (one.track?.stem ?? one.id) === id)

  /**
   * Sends the section and every stem to what the states now ask for. What is on its way there already is left alone,
   * unless `mayHurry` lets it get there sooner. Both functions get a stem, or null for the section. `mayRing`: what leaves in the middle
   * of its loop may fade for longer, for the sake of its tail.
   */
  function follow(
    timing: (stem: string | null) => { at: number; fade: number },
    mayHurry: (stem: string | null) => boolean = () => false,
    mayRing = false,
  ): Changes {
    const changes: Changes = { stems: [], section: null }
    if (!cue) return changes
    const time = now()
    // One that is only handed over, from itself to an arrangement or back, doesn't change.
    const loudest = (id: string) => Math.max(0, ...soundsOf(id).map((one) => laneTarget(lanes.get(one.id) ?? steadyLane(0))))
    const shared = new Map(played.flatMap(({ track }) => (track ? [[track.stem, loudest(track.stem)] as const] : [])))
    for (const [id, to] of wantedVolumes(cue)) {
      const before = settle(lanes.get(id) ?? steadyLane(0), time)
      if (laneTarget(before) === to && !(before.pending && mayHurry(id))) continue
      const { at, fade: wanted } = timing(id)
      const parts = allParts().flatMap((part) => {
        const voice = part.voices.get(id)
        return voice ? [{ part, voice }] : []
      })
      const fade = mayRing && to === 0 ? Math.max(wanted, ...parts.map(({ part, voice }) => leaveFade(part, voice, at, wanted))) : wanted
      const after = playback ? retarget(before, to, time, at, Math.max(MIN_FADE, fade)) : steadyLane(to)
      lanes.set(id, after)
      if (laneTarget(before) === to && after.pending?.at === before.pending?.at) continue
      const stem = played.find((one) => one.id === id)
      for (const { part, voice } of parts) {
        applyLane(voice.fader, after, time)
        if (stem) shapeRing(cue, stem, part, voice, before, after)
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
    switchSection(cue, playback, to, time, at, Math.max(MIN_FADE, fade), mayRing)
    changes.section = { to, at: stays ? time : at }
    return changes
  }

  /** Clicks from one beat to another, again and again or, for a count, once. */
  function startClick(playing: Cue, from: number, to: number, at: number, offset: number, volume: number, isCount: boolean) {
    const track = clickTrack(playing, from, to, context.sampleRate)
    const buffer = context.createBuffer(1, track.length, context.sampleRate)
    buffer.copyToChannel(track, 0)
    const source = context.createBufferSource()
    // Only once it is filled: Firefox takes what is in it now.
    source.buffer = buffer
    source.loop = !isCount
    source.loopEnd = (to - from) * beatSeconds(playing)
    const gain = context.createGain()
    gain.gain.value = volume
    source.connect(gain).connect(master)
    const click = { source, gain, isCount }
    source.onended = () => {
      gain.disconnect()
      clicks = clicks.filter((one) => one !== click)
    }
    source.start(at, offset)
    clicks.push(click)
  }

  function stopClicks(which: (isCount: boolean) => boolean = () => true) {
    const time = now()
    for (const { source, gain } of clicks.filter(({ isCount }) => which(isCount))) {
      gain.gain.setTargetAtTime(0, time, SMOOTHING)
      source.stop(time + SMOOTHING * 7)
    }
    clicks = clicks.filter(({ isCount }) => !which(isCount))
  }

  /** The click that goes along with the music. It repeats like a stem of one bar, or like the range. */
  function clickAlong() {
    if (!cue || !playback || clickVolume === 0) return
    const { from, to } = range ?? { from: 0, to: cue.beatsPerBar }
    const at = Math.max(playback.begin, toFrame(now() + LEAD))
    startClick(cue, from, to, at, Math.max(0, toFrame((at - playback.start) % ((to - from) * beatSeconds(cue)))), clickVolume, false)
  }

  function begin(beat = startBeat, countIn = 0) {
    if (!cue) return
    const playing = cue
    resetLanes()
    const section = resolveSection(playing, direction)
    // Minutes of audio may have to be put together for this. Only then is it known when the music can begin.
    const heard = played.filter((stem) => stem.section === undefined || stem.section === section)
    const sounds = new Map(heard.map((stem) => [stem.id, prepareSound(playing, stem)] as const))
    for (const stem of heard) if (sounds.get(stem.id)) for (const [key, wanted] of wantedEffects(stem)) effectEntry(playing, key, wanted)
    const time = now()
    const at = toFrame(time + START_DELAY + countIn * beatSeconds(playing))
    const first = range && (beat < range.from || beat >= range.to) ? range.from : beat
    const start = at - (first - (range?.from ?? 0)) * beatSeconds(playing)
    const open = (id: string | null) => openPart(playing, id, start, at, first === 0 ? steadyLane(1) : retarget(steadyLane(0), 1, time, at, SEEK_FADE), sounds)
    playback = { start, begin: at, countIn, base: open(null), current: section === null ? null : open(section), change: null, ending: [] }
    if (countIn > 0) startClick(playing, first - countIn, first, toFrame(time + START_DELAY), 0, clickVolume || COUNT_VOLUME, true)
    clickAlong()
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
    if (stem.arrangement) {
      const loaded = played.every((one) => one.track?.arrangement !== stem.id || audio.has(one.assetId))
      return { ...soundSnapshot(stem, time), loaded, resting: false }
    }
    // By itself or in an arrangement: what is heard, or will be.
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

  /** The first round of a loop, and what is added to it in the others. */
  function apart(loop: AudioBuffer, first: AudioBuffer): Loaded {
    if (first.length !== loop.length || first.numberOfChannels !== loop.numberOfChannels || first.sampleRate !== loop.sampleRate) {
      throw new Error('The first round must be as long as the loop, with as many channels')
    }
    const ring = context.createBuffer(loop.numberOfChannels, loop.length, loop.sampleRate)
    let most = 0
    for (let channel = 0; channel < loop.numberOfChannels; channel++) {
      const once = first.getChannelData(channel)
      const rest = loop.getChannelData(channel).map((value, i) => value - (once[i] as number))
      for (const value of rest) most = Math.max(most, Math.abs(value))
      ring.copyToChannel(rest, channel)
    }
    return most < RING_LEAST ? { buffer: loop, ring: null, isApart: true } : { buffer: first, ring, isApart: true }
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

    async setAudio(assetId, input, first) {
      const version = bumpVersion(assetId)
      const buffer = await decode(input)
      const loaded = first ? apart(buffer, first) : { buffer, ring: null, isApart: false }
      if (!disposed && versions.get(assetId) === version) {
        for (const part of allParts()) {
          for (const [id, voice] of part.voices) if (voice.assetId === assetId) stopVoice(part, id)
        }
        audio.set(assetId, loaded)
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
      dropSlices(next)
      notify()
    },

    start({ countIn = 0 } = {}) {
      if (!(Number.isFinite(countIn) && countIn >= 0)) throw new Error('A count-in must have 0 beats or more')
      if (disposed) throw new Error('The engine is disposed')
      if (!cue) throw new Error('Set a cue first')
      if (playback) return
      // Not for an offline context, which its owner starts. Until it resumes its time stands still, so everything can be scheduled already.
      if ('close' in context && context.state === 'suspended') void (context as AudioContext).resume()
      begin(startBeat, countIn)
      notify()
    },

    setClick(volume) {
      const next = Math.max(0, volume)
      if (next === clickVolume) return
      clickVolume = next
      stopClicks((isCount) => !isCount)
      clickAlong()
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
        true,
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

    listen(id) {
      const known = taps.get(id)
      if (known) return known
      const tap = context.createGain()
      taps.set(id, tap)
      for (const stem of played) {
        if (!namesOf(stem).includes(id)) continue
        for (const part of allParts()) {
          const voice = part.voices.get(stem.id)
          if (voice) connectTap(part, voice, id)
        }
      }
      return tap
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
        countIn: cue && playback && playback.countIn > 0 && heardTime() < playback.begin
          ? Math.min(playback.countIn, (playback.begin - heardTime()) / beatSeconds(cue)) : null,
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
