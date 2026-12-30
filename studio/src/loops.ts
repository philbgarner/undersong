// The sound of the loops made here: rendered when their notes or the tempo change, and written to a file when one is asked for.
import type { Engine, Stereo } from '../../src/index.ts'
import { canEncodeOgg, encodeLoop, OPUS_RATE, wavFile, type Pattern } from '../../src/synth/index.ts'
import type { Bench } from './bench.ts'
import { renderLoop } from './renderLoop.ts'

interface Version {
  pattern: Pattern
  bpm: number
  beatsPerBar: number
}

const isSame = (a: Version | undefined, b: Version | undefined) =>
  a?.pattern === b?.pattern && a?.bpm === b?.bpm && a?.beatsPerBar === b?.beatsPerBar

export interface Loops {
  /** Renders what has changed. What changes again meanwhile is rendered once more after that. */
  update(bench: Bench): void
  /** For a loop whose file is there already. `file` is its name. */
  opened(bench: Bench, id: string, file: string): void
  forget(id: string): void
  /** Writes the files of these loops into `sources`, where they are missing. */
  writeFiles(ids: readonly string[]): Promise<void>
  /** The end of each file's name, by id. */
  readonly endings: ReadonlyMap<string, string>
}

export function createLoops(engine: Engine, sources: Map<string, Blob>, onError: (id: string, error: unknown) => void): Loops {
  const wanted = new Map<string, Version>()
  const made = new Map<string, Version>()
  const sounds = new Map<string, Stereo>()
  const running = new Map<string, Promise<void>>()
  const endings = new Map<string, string>()

  async function run(id: string) {
    for (let next = wanted.get(id); next && !isSame(next, made.get(id)); next = wanted.get(id)) {
      const version = next
      try {
        const sound = await renderLoop(version.pattern, version, OPUS_RATE)
        // Removed meanwhile, or replaced by another project.
        if (!wanted.has(id)) return
        const buffer = new AudioBuffer({ length: sound[0].length, numberOfChannels: 2, sampleRate: OPUS_RATE })
        sound.forEach((side, channel) => buffer.getChannelData(channel).set(side))
        sounds.set(id, sound)
        sources.delete(id)
        await engine.setAudio(id, buffer)
      } catch (error) {
        onError(id, error)
      }
      made.set(id, version)
    }
  }

  function forget(id: string) {
    for (const map of [wanted, made, sounds, endings]) map.delete(id)
  }

  const versionOf = ({ bpm, beatsPerBar }: Bench, pattern: Pattern): Version => ({ pattern, bpm, beatsPerBar })

  return {
    endings,
    forget,

    update(bench) {
      for (const { id, pattern } of bench.stems) {
        if (!pattern) continue
        wanted.set(id, versionOf(bench, pattern))
        if (!running.has(id)) running.set(id, run(id).finally(() => running.delete(id)))
      }
    },

    opened(bench, id, file) {
      const pattern = bench.stems.find((stem) => stem.id === id)?.pattern
      if (!pattern) return
      wanted.set(id, versionOf(bench, pattern))
      made.set(id, versionOf(bench, pattern))
      endings.set(id, /\.\w+$/.exec(file)?.[0] ?? '')
    },

    async writeFiles(ids) {
      const isOgg = await canEncodeOgg()
      for (const id of ids) {
        await running.get(id)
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
