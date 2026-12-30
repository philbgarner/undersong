import { useEffect, useEffectEvent, useState } from 'react'
import { createLog } from 'atomic-tui'
import {
  beatSeconds, createEngine, fitLength, packProject, PROJECT_EXTENSION, serializeProject, SETTINGS_EXTENSION, uniqueFileName, uniqueId,
  unpackProject, type Changes,
} from '../../src/index.ts'
import { download, pickFiles } from './browserFiles.ts'
import { areasFor, audioFiles, benchCue, benchProject, defaultPlays, EMPTY_BENCH, projectBench, type Area, type Bench, type BenchStem } from './bench.ts'
import { demoTones } from './demoTones.ts'
import { LOG_WARNING } from './palettes.ts'

/** More than this between a file and whole bars is worth a warning. In seconds. */
const OFF_BY = 0.02
export const START_VOLUME = 0.8

const engine = createEngine({ volume: START_VOLUME })
const log = createLog()
/** The audio files as they came, by the id of their stem, to be saved again. */
const sources = new Map<string, Blob>()
const WARNING = { color: LOG_WARNING }

const inWords = (error: unknown) => (error instanceof Error ? error.message : String(error))

function describe({ stems, section }: Changes, { stems: all }: Bench): string {
  const now = engine.context.currentTime
  const when = (at: number) => (at - now > 0.005 ? `in ${(at - now).toFixed(1)} s` : 'now')
  const parts = stems.map(({ stem, to, at }) => {
    const name = all.find(({ id }) => id === stem)?.name ?? stem
    return `${name} to ${Math.round(to * 100)}% ${when(at)}`
  })
  if (section) {
    const names = all.filter(({ plays }) => section.to === (plays === 'always' ? plays : `area-${plays}`)).map(({ name }) => name)
    parts.push(names.length > 0 ? `${names.join(' + ')} ${when(section.at)}` : `silence ${when(section.at)}`)
  }
  return parts.join(', ') || 'nothing changes'
}

export function useBench() {
  const [bench, setBench] = useState<Bench>(EMPTY_BENCH)
  const [inside, setInside] = useState<ReadonlySet<Area>>(new Set())
  const [loading, setLoading] = useState(false)
  /** The bench as it was last saved or opened. */
  const [saved, setSaved] = useState(bench)
  /** What is to replace this project, once the user agrees to lose what is there. */
  const [waiting, setWaiting] = useState<File | 'new' | null>(null)
  const unsaved = bench !== saved && (bench.stems.length > 0 || bench.credits.trim() !== '')

  useEffect(() => engine.setCue(benchCue(bench)), [bench])

  const change = (part: Partial<Bench>) => setBench((old) => ({ ...old, ...part }))
  const changeStem = (id: string, part: Partial<Omit<BenchStem, 'id'>>) =>
    setBench((old) => ({ ...old, stems: old.stems.map((stem) => (stem.id === id ? { ...stem, ...part } : stem)) }))

  async function add(files: readonly { name: string; input: Blob }[], grid: Partial<Bench> = {}) {
    setLoading(true)
    const timed = { ...bench, ...grid }
    const taken = bench.stems.map((stem) => stem.id)
    const jobs = files.map(({ name, input }) => {
      const id = uniqueId(name.replace(/\.\w+$/, ''), taken)
      taken.push(id)
      return { id, name, input }
    })
    const added = await Promise.all(
      jobs.map(async ({ id, name, input }) => {
        try {
          const { duration } = await engine.setAudio(id, input)
          sources.set(id, input)
          return { id, name, duration, ...fitLength(timed, duration) }
        } catch (error) {
          log.add(`${name} can't be used: ${inWords(error)}`, WARNING)
          return null
        }
      }),
    )
    const good = added.filter((one) => one !== null)
    for (const { name, duration, bars, offBy } of good) {
      log.add(`${name}: ${duration.toFixed(3)} s, ${bars} bars at ${timed.bpm} BPM`)
      if (Math.abs(offBy) > OFF_BY) {
        log.add(`${name} is ${Math.abs(offBy).toFixed(2)} s ${offBy > 0 ? 'longer' : 'shorter'} than that. Is the BPM right?`, WARNING)
      }
    }
    setBench((old) => {
      const stems = [
        ...old.stems,
        ...good.map(({ id, name, duration }, i) => ({ id, name, duration, volume: 1, plays: defaultPlays(old.stems.length + i) })),
      ]
      return {
        ...old,
        ...grid,
        bars: good.length === 0 ? old.bars : Math.max(old.stems.length === 0 ? 1 : old.bars, ...good.map((one) => one.bars)),
        areas: areasFor(stems, old.areas),
        stems,
      }
    })
    setLoading(false)
  }

  /** Empties the engine, for another project. */
  function clear() {
    engine.stop()
    engine.reset()
    setInside(new Set())
    for (const id of sources.keys()) engine.removeAudio(id)
    sources.clear()
  }

  async function open(file: File) {
    setLoading(true)
    try {
      const { project, audio } = await unpackProject(file)
      // Everything is tried before anything is replaced, so a bad file costs nothing.
      const buffers = await Promise.all(
        [...audio].map(async ([id, blob]) => [id, await engine.context.decodeAudioData(await blob.arrayBuffer())] as const),
      )
      const next = projectBench(project, new Map(buffers.map(([id, { duration }]) => [id, duration])))
      clear()
      for (const [id, blob] of audio) sources.set(id, blob)
      await Promise.all(buffers.map(([id, buffer]) => engine.setAudio(id, buffer)))
      setBench(next)
      setSaved(next)
      log.add(`opened ${file.name}: ${next.stems.length} stems`)
    } catch (error) {
      log.add(`${file.name} can't be opened: ${inWords(error)}`, WARNING)
    }
    setLoading(false)
  }

  function replaceWith(next: File | 'new') {
    setWaiting(null)
    if (next !== 'new') return void open(next)
    clear()
    setBench(EMPTY_BENCH)
    setSaved(EMPTY_BENCH)
    log.add('new project')
  }

  function replaceOrAsk(next: File | 'new') {
    if (unsaved) setWaiting(next)
    else replaceWith(next)
  }

  const fileName = (extension: string) => uniqueFileName(`${bench.name.trim() || 'music'}${extension}`, [])

  async function save() {
    setLoading(true)
    try {
      const name = fileName(PROJECT_EXTENSION)
      download(name, await packProject(benchProject(bench), sources))
      setSaved(bench)
      log.add(`saved as ${name}, in your downloads`)
    } catch (error) {
      log.add(`It can't be saved: ${inWords(error)}`, WARNING)
    }
    setLoading(false)
  }

  function exportSettings() {
    try {
      const name = fileName(SETTINGS_EXTENSION)
      download(name, new Blob([serializeProject(benchProject(bench))], { type: 'application/json' }))
      log.add(`exported as ${name}, without the audio. To open it here again, save the project too.`)
    } catch (error) {
      log.add(`It can't be exported: ${inWords(error)}`, WARNING)
    }
  }

  function addFiles(files: Iterable<File>) {
    const all = [...files]
    const project = all.find((file) => file.name.toLowerCase().endsWith('.zip'))
    if (project) return replaceOrAsk(project)
    const audio = audioFiles(all)
    if (audio.length < all.length) log.add(`${all.length - audio.length} of the files are not audio`, WARNING)
    if (audio.length > 0) void add(audio.map((file) => ({ name: file.name, input: file })))
  }

  const dropFiles = useEffectEvent((event: DragEvent) => {
    event.preventDefault()
    if (event.dataTransfer && !loading) addFiles(event.dataTransfer.files)
  })
  useEffect(() => {
    const over = (event: DragEvent) => event.preventDefault()
    const drop = (event: DragEvent) => dropFiles(event)
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [])

  useEffect(() => {
    if (!unsaved) return
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [unsaved])

  return {
    bench,
    unsaved,
    waiting,
    replace: () => waiting && replaceWith(waiting),
    newProject: () => replaceOrAsk('new'),
    forgetWaiting: () => setWaiting(null),
    save: () => void save(),
    exportSettings,
    openProject: () => pickFiles('.zip', false, ([file]) => file && replaceOrAsk(file)),
    inside,
    loading,
    log,
    change,
    changeStem,

    removeStem(id: string) {
      engine.removeAudio(id)
      sources.delete(id)
      setBench((old) => ({ ...old, stems: old.stems.filter((stem) => stem.id !== id) }))
    },

    pickFiles: () => pickFiles('audio/*', true, addFiles),

    addDemo() {
      void add(demoTones(engine.context.sampleRate), bench.stems.length === 0 ? { bpm: 120, beatsPerBar: 4 } : {})
    },

    play: () => engine.start(),
    stop: () => engine.stop(),
    setVolume: (volume: number) => engine.setVolume(volume),

    toggleArea(area: Area) {
      const event = inside.has(area) ? 'leave' : 'enter'
      const changes = engine.send(event, area)
      log.add(`${event} area ${area}: ${describe(changes, bench)}`)
      const next = new Set(inside)
      if (!next.delete(area)) next.add(area)
      setInside(next)
    },

    addArea: () => setBench((old) => ({ ...old, areas: old.areas + 1 })),

    /** Take away the last area. Only while no stem plays there. */
    removeArea() {
      const last: Area = `${bench.areas}`
      if (bench.areas < 2 || areasFor(bench.stems, 0) === bench.areas) return
      if (inside.has(last)) {
        engine.send('leave', last)
        setInside(new Set([...inside].filter((area) => area !== last)))
      }
      setBench((old) => ({ ...old, areas: old.areas - 1 }))
    },

    reset() {
      engine.reset()
      setInside(new Set())
      log.add('reset: outside every area')
    },
  }
}

export interface LiveStem {
  /** From 0 to METER_STEPS. */
  level: number
  target: number
  /** Beats until a waiting change begins, or null. */
  wait: number | null
}
export interface Live {
  playing: boolean
  bar: number
  beat: number
  /** The length of the loop that plays. */
  bars: number
  stems: Readonly<Record<string, LiveStem>>
}

export const METER_STEPS = 20

function readLive(bpm: number): Live {
  const { playing, position, stems, time, bars } = engine.snapshot()
  const beat = beatSeconds({ bpm, beatsPerBar: 1 })
  return {
    playing,
    bar: position?.bar ?? 0,
    beat: position?.beat ?? 0,
    bars,
    stems: Object.fromEntries(
      [...stems].map(([id, { value, target, pending }]) => [
        id,
        { level: Math.round(value * METER_STEPS), target, wait: pending && Math.ceil((pending.at - time) / beat) },
      ]),
    ),
  }
}

/** What the engine is doing, looked at every frame. Renders again only when something visible changed. */
export function useLive(bpm: number): Live {
  const [live, setLive] = useState(() => readLive(bpm))
  useEffect(() => {
    let frame = 0
    let last = ''
    const look = () => {
      const next = readLive(bpm)
      const key = JSON.stringify(next)
      if (key !== last) setLive(next)
      last = key
      frame = requestAnimationFrame(look)
    }
    look()
    return () => cancelAnimationFrame(frame)
  }, [bpm])
  return live
}
