// The sound of what is made here. Loops: worked out when something they are made of changes, and written to a file when one
// is asked for. Compositions: the engine plays them live, so they are mixed only for a file.
import type { Engine, Stereo } from '../../src/index.ts'
import { canEncodeOgg, encodeLoop, OPUS_RATE, wavFile, type Composition, type Ingredient, type Pattern } from '../../src/synth/index.ts'
import { isMade, type Bench, type BenchStem } from './bench.ts'
import { render } from './renderLoop.ts'

interface Version {
  /** Everything it is made of. As long as none of it changes, neither does the sound. */
  parts: readonly unknown[]
  /** Only for a file: the engine has no use for it. */
  isMix?: boolean
  make(): Promise<Stereo>
}

const isSame = (a: Version, b: Version | undefined) =>
  a.parts.length === b?.parts.length && a.parts.every((part, i) => part === b.parts[i])

export interface Loops {
  /** Makes what has changed. What changes again meanwhile is made once more after that. */
  update(bench: Bench): void
  /** For a stem whose file is there already. `file` is its name. */
  opened(bench: Bench, id: string, file: string): void
  forget(id: string): void
  /** Writes the files of these stems into `sources`, where they are missing. */
  writeFiles(ids: readonly string[]): Promise<void>
  /** The end of each file's name, by id. */
  readonly endings: ReadonlyMap<string, string>
}

export function createLoops(engine: Engine, sources: Map<string, Blob>, onError: (id: string, error: unknown) => void): Loops {
  const wanted = new Map<string, Version>()
  const made = new Map<string, Version>()
  const sounds = new Map<string, Stereo>()
  /** The files that compositions use. */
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

  /** The sound of a stem for a composition. */
  async function channelsOf({ id, pattern }: BenchStem): Promise<readonly Float32Array[]> {
    if (!pattern) return decodeFile(id)
    await running.get(id)
    const known = sounds.get(id)
    if (known) return known
    // From an opened project. Its notes sound better than its file, which has been through an encoder.
    const version = wanted.get(id)
    if (!version) throw new Error('one of its stems is gone')
    const sound = await version.make()
    if (wanted.get(id) === version) sounds.set(id, sound)
    return sound
  }

  const patternVersion = ({ bpm, beatsPerBar }: Bench, pattern: Pattern): Version => ({
    parts: [pattern, bpm, beatsPerBar],
    make: () => render({ kind: 'pattern', pattern, grid: { bpm, beatsPerBar }, sampleRate: OPUS_RATE }),
  })

  function compositionVersion({ bpm, beatsPerBar, echo, reverb, stems }: Bench, composition: Composition): Version {
    const used = composition.tracks.flatMap(({ stem, bars }) => (bars.length > 0 ? stems.filter(({ id }) => id === stem) : []))
    return {
      isMix: true,
      parts: [
        composition, bpm, beatsPerBar,
        ...(used.some((stem) => stem.echo > 0) ? [echo.beats, echo.repeat] : [null, null]),
        used.some((stem) => stem.reverb > 0) ? reverb.seconds : null,
        ...used.flatMap((stem) => [stem.id, stem.pattern, stem.echo, stem.reverb, stem.lowCut, stem.highCut]),
      ],
      async make() {
        const ingredients = await Promise.all(
          used.map(async (stem): Promise<[string, Ingredient]> => {
            const { lowCut, highCut } = stem
            const cuts = { ...(lowCut === undefined ? {} : { lowCut }), ...(highCut === undefined ? {} : { highCut }) }
            return [stem.id, { channels: await channelsOf(stem), echo: stem.echo, reverb: stem.reverb, ...cuts }]
          }),
        )
        return render({
          kind: 'composition', composition, ingredients: new Map(ingredients), effects: { echo, reverb }, grid: { bpm, beatsPerBar }, sampleRate: OPUS_RATE,
        })
      },
    }
  }

  const versionOf = (bench: Bench, { pattern, composition }: BenchStem) =>
    pattern ? patternVersion(bench, pattern) : composition ? compositionVersion(bench, composition) : null

  async function run(id: string) {
    for (let next = wanted.get(id); next && !isSame(next, made.get(id)); next = wanted.get(id)) {
      const version = next
      try {
        const sound = await version.make()
        // Removed meanwhile, or replaced by another project.
        if (!wanted.has(id)) return
        sounds.set(id, sound)
        sources.delete(id)
        made.set(id, version)
        if (version.isMix) continue
        const buffer = new AudioBuffer({ length: sound[0].length, numberOfChannels: 2, sampleRate: OPUS_RATE })
        sound.forEach((side, channel) => buffer.getChannelData(channel).set(side))
        await engine.setAudio(id, buffer)
      } catch (error) {
        if (!wanted.has(id)) return
        onError(id, error)
      }
      made.set(id, version)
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
      for (const map of [wanted, made, sounds, decoded, endings]) map.delete(id)
    },

    update(bench) {
      for (const stem of bench.stems) {
        const version = versionOf(bench, stem)
        if (version) wanted.set(stem.id, version)
      }
      for (const { id, pattern } of bench.stems) if (pattern) void start(id)
    },

    opened(bench, id, file) {
      const stem = bench.stems.find((one) => one.id === id)
      const version = stem && isMade(stem) && versionOf(bench, stem)
      if (!version) return
      wanted.set(id, version)
      made.set(id, version)
      endings.set(id, /\.\w+$/.exec(file)?.[0] ?? '')
    },

    async writeFiles(ids) {
      const isOgg = await canEncodeOgg()
      for (const id of ids) {
        await start(id)
        const sound = sounds.get(id)
        if (sources.has(id) || !sound) continue
        const file = isOgg ? await encodeLoop(sound) : wavFile(sound, OPUS_RATE)
        // Not when it has changed while this was written.
        if (sounds.get(id) !== sound) throw new Error('The loop changed while it was being saved. Try again')
        sources.set(id, file)
        endings.set(id, isOgg ? '.ogg' : '.wav')
      }
    },
  }
}
