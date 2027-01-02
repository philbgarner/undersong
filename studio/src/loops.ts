// The sound of what is made here. Loops: worked out when something they are made of changes, and written to a file when one
// is asked for. Arrangements: the engine plays them live, so they are mixed only for a file.
import type { Engine, Stereo } from '../../src/index.ts'
import { canEncodeOgg, encodeLoop, OPUS_RATE, patternSeconds, wavFile, type Arrangement, type Ingredient, type Pattern } from '../../src/synth/index.ts'
import { assetOf, isMade, type Bench, type BenchStem } from './bench.ts'
import { render, type Made } from './renderLoop.ts'

interface Version {
  /** Everything it is made of. As long as none of it changes, neither does the sound. */
  parts: readonly unknown[]
  /** Only for a file: the engine has no use for it. */
  isMix?: boolean
  /** With `tail` it is played once, for a file. */
  make(tail?: boolean): Promise<Made>
  /** How long its loop is, in seconds. */
  seconds: number
}

/** What a sound can be saved as. */
export type FileFormat = 'ogg' | 'wav16' | 'wav24'

const isSame = (a: Version, b: Version | undefined) =>
  a.parts.length === b?.parts.length && a.parts.every((part, i) => part === b.parts[i])

export interface Loops {
  /**
   * Makes what has changed. What changes again meanwhile is made once more after that. `heard` has patterns that are heard in place of
   * those of their stems, such as with one drum alone. Files and mixes are never made of them.
   */
  update(bench: Bench, heard?: ReadonlyMap<string, Pattern>): void
  /** How loud each drum is over the loop, as it is heard. */
  levels(id: string): readonly Float32Array[] | undefined
  /**
   * For a stem whose file is there already. `file` is its name. Its sound is still made anew from its notes, as a file can't tell what
   * rings on from its end.
   */
  opened(bench: Bench, id: string, file: string): void
  forget(id: string): void
  /** Writes the files of these stems into `sources`, where they are missing. Their tails come after the last bar. */
  writeFiles(ids: readonly string[]): Promise<void>
  /**
   * One of them as a file by itself, with the end of its name. `isWrapped`: what rings on is mixed into its start, for a player that
   * only repeats the file. Otherwise it comes after the last bar.
   */
  fileOf(id: string, format: FileFormat, isWrapped: boolean): Promise<{ file: Blob; ending: string }>
  /** The end of each file's name, by id. */
  readonly endings: ReadonlyMap<string, string>
}

export function createLoops(engine: Engine, sources: Map<string, Blob>, onError: (id: string, error: unknown) => void): Loops {
  const wanted = new Map<string, Version>()
  const made = new Map<string, Version>()
  const sounds = new Map<string, Made>()
  /** What is heard in place of the sound of a stem. */
  const instead = new Map<string, Version>()
  /** What the engine plays, and how loud its drums are. */
  const heard = new Map<string, { version: Version; levels: Float32Array[] | undefined }>()
  /** What the file of a stem in `sources` was made from. */
  const written = new Map<string, Version>()
  /** The files that arrangements use. */
  const decoded = new Map<string, { blob: Blob; channels: Promise<Float32Array[]> }>()
  const running = new Map<string, Promise<void>>()
  const endings = new Map<string, string>()

  function decodeFile(id: string): Promise<Float32Array[]> {
    const blob = sources.get(id)
    if (!blob) return Promise.reject(new Error('the audio of one of its stems is missing'))
    const known = decoded.get(id)
    if (known?.blob === blob) return known.channels
    const channels = blob.arrayBuffer()
      .then((bytes) => new OfflineAudioContext(2, 1, OPUS_RATE).decodeAudioData(bytes))
      .then((buffer) => Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, channel) => buffer.getChannelData(channel)))
    decoded.set(id, { blob, channels })
    return channels
  }

  /** The sound of a stem for an arrangement. */
  async function soundOf(stem: BenchStem): Promise<Pick<Ingredient, 'channels' | 'first' | 'bars' | 'from'>> {
    const { id, pattern, bars, from } = stem
    if (!pattern) return { channels: await decodeFile(assetOf(stem)), ...(bars === undefined ? {} : { bars }), ...(from === undefined ? {} : { from }) }
    const parts = ({ loop, first }: Made) => ({ channels: loop, ...(first ? { first } : {}) })
    await running.get(id)
    const known = sounds.get(id)
    if (known) return parts(known)
    const version = wanted.get(id)
    if (!version) throw new Error('one of its stems is gone')
    const sound = await version.make()
    if (wanted.get(id) === version) sounds.set(id, sound)
    return parts(sound)
  }

  const patternVersion = ({ bpm, beatsPerBar }: Bench, pattern: Pattern): Version => ({
    parts: [pattern, bpm, beatsPerBar],
    seconds: patternSeconds(pattern, { bpm, beatsPerBar }),
    make: (tail = false) => render({ kind: 'pattern', tail, pattern, grid: { bpm, beatsPerBar }, sampleRate: OPUS_RATE }),
  })

  function arrangementVersion({ bpm, beatsPerBar, stems }: Bench, arrangement: Arrangement): Version {
    const used = arrangement.tracks.flatMap(({ stem, bars }) => (bars.length > 0 ? stems.filter(({ id, plays }) => id === stem && plays !== 'never') : []))
    return {
      isMix: true,
      seconds: patternSeconds(arrangement, { bpm, beatsPerBar }),
      parts: [
        arrangement, bpm, beatsPerBar,
        ...used.flatMap((stem) => [stem.id, stem.pattern, stem.echo, stem.reverb, stem.lowCut, stem.highCut, stem.bars, stem.from]),
      ],
      async make(tail = false) {
        const ingredients = await Promise.all(
          used.map(async (stem): Promise<[string, Ingredient]> => {
            const { lowCut, highCut } = stem
            const cuts = { ...(lowCut === undefined ? {} : { lowCut }), ...(highCut === undefined ? {} : { highCut }) }
            return [stem.id, { ...(await soundOf(stem)), echo: stem.echo, reverb: stem.reverb, ...cuts }]
          }),
        )
        return render({
          kind: 'arrangement', tail, arrangement, ingredients: new Map(ingredients), grid: { bpm, beatsPerBar }, sampleRate: OPUS_RATE,
        })
      },
    }
  }

  function bufferOf(sound: Stereo): AudioBuffer {
    const buffer = new AudioBuffer({ length: sound[0].length, numberOfChannels: 2, sampleRate: OPUS_RATE })
    sound.forEach((side, channel) => buffer.getChannelData(channel).set(side))
    return buffer
  }

  /** In samples, as it is rendered. */
  const framesOf = ({ seconds }: Version) => Math.ceil(seconds * OPUS_RATE - 1e-3)

  const versionOf = (bench: Bench, { pattern, arrangement }: BenchStem) =>
    pattern ? patternVersion(bench, pattern) : arrangement ? arrangementVersion(bench, arrangement) : null

  async function run(id: string) {
    const play = async (version: Version, sound: Made) => {
      heard.set(id, { version, levels: sound.levels })
      await engine.setAudio(id, bufferOf(sound.loop), sound.first && bufferOf(sound.first))
    }
    for (let next = wanted.get(id); next; next = wanted.get(id)) {
      const version = next
      const other = instead.get(id)
      const isMade = isSame(version, made.get(id))
      const isHeard = version.isMix || isSame(other ?? version, heard.get(id)?.version)
      if (isMade && isHeard) return
      // First what is waited for, and then the sound of the stem itself.
      const isOther = other !== undefined && !isHeard
      const known = isMade ? sounds.get(id) : undefined
      try {
        const sound = isOther ? await other.make() : known ?? await version.make()
        // Removed meanwhile, or replaced by another project.
        if (!wanted.has(id)) return
        if (isOther) {
          await play(other, sound)
          continue
        }
        sounds.set(id, sound)
        if (!isSame(version, written.get(id))) sources.delete(id)
        made.set(id, version)
        if (!version.isMix && !instead.has(id)) await play(version, sound)
      } catch (error) {
        if (!wanted.has(id)) return
        onError(id, error)
        // Not again, until it changes.
        if (isOther) heard.set(id, { version: other, levels: undefined })
        else {
          made.set(id, version)
          if (!other) heard.set(id, { version, levels: undefined })
        }
      }
    }
  }

  function start(id: string): Promise<void> {
    const known = running.get(id)
    if (known) return known
    const started = run(id).finally(() => running.delete(id))
    running.set(id, started)
    return started
  }

  return {
    endings,

    forget(id) {
      for (const map of [wanted, made, sounds, instead, heard, written, decoded, endings]) map.delete(id)
    },

    levels: (id) => heard.get(id)?.levels,

    update(bench, others = new Map()) {
      for (const stem of bench.stems) {
        const version = versionOf(bench, stem)
        if (version) wanted.set(stem.id, version)
        const other = others.get(stem.id)
        if (other) instead.set(stem.id, patternVersion(bench, other))
        else instead.delete(stem.id)
      }
      for (const { id, pattern } of bench.stems) if (pattern) void start(id)
    },

    opened(bench, id, file) {
      const stem = bench.stems.find((one) => one.id === id)
      const version = stem && isMade(stem) && versionOf(bench, stem)
      if (!version) return
      written.set(id, version)
      endings.set(id, /\.\w+$/.exec(file)?.[0] ?? '')
    },

    async fileOf(id, format, isWrapped) {
      await start(id)
      const version = made.get(id)
      const sound = isWrapped ? sounds.get(id) : await version?.make(true)
      if (!sound || !version) throw new Error('It has no sound yet')
      if (format === 'ogg' && (await canEncodeOgg())) return { file: await encodeLoop(sound.loop, framesOf(version)), ending: '.ogg' }
      return { file: wavFile(sound.loop, OPUS_RATE, format === 'wav24' ? 24 : 16, framesOf(version)), ending: '.wav' }
    },

    async writeFiles(ids) {
      const isOgg = await canEncodeOgg()
      for (const id of ids) {
        await start(id)
        const version = made.get(id)
        if (sources.has(id) || !version) continue
        const sound = await version.make(true)
        const file = isOgg ? await encodeLoop(sound.loop, framesOf(version)) : wavFile(sound.loop, OPUS_RATE, 16, framesOf(version))
        // Not when it has changed while this was written.
        if (made.get(id) !== version || !isSame(version, wanted.get(id))) throw new Error('The loop changed while it was being saved. Try again')
        sources.set(id, file)
        written.set(id, version)
        endings.set(id, isOgg ? '.ogg' : '.wav')
      }
    },
  }
}
