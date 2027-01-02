import { useEffect, useEffectEvent, useState } from 'react'
import { createLog } from 'atomic-tui'
import {
  beatSeconds, createEngine, DEFAULT_ECHO, DEFAULT_REVERB, fitLength, loopSecondsOf, packProject, PROJECT_EXTENSION, serializeProject, SETTINGS_EXTENSION, uniqueFileName, uniqueId,
  unpackProject, unpackSources, type BeatRange, type Changes, type Grid, type Stereo,
} from '../../src/index.ts'
import {
  createArrangement, createPattern, DRUM_LEVEL_RATE, renderNote, renderPatternNote, soloDrums, type Arrangement, type Instrument, type Note, type Pattern, type Preset,
} from '../../src/synth/index.ts'
import { download, pickFiles } from './browserFiles.ts'
import {
  areasFor, assetOf, audioFiles, benchCue, benchProject, cuttingBench, defaultPlays, editingBench, EMPTY_BENCH, isMade, projectBench, shareEffects, stemLabel, takenIds, listenedBench, usedSources, withCopy, withCut, withSolo, withLoopBars, withDurations, withoutStem, type Area, type Bench,
  type BenchStem, type Listening,
} from './bench.ts'
import { demoLoops } from './demoLoops.ts'
import type { Source, SourceChoice } from './ToneDialog.tsx'
import { createLoops, type FileFormat } from './loops.ts'
import { context as audioContext, output, peaksOf } from './output.ts'
import { LOG_WARNING } from './palettes.ts'

/** More than this between a file and whole bars is worth a warning. In seconds. */
const OFF_BY = 0.02
const CLICK_VOLUME = 0.5
export const START_VOLUME = 0.8

const engine = createEngine({ context: audioContext, destination: output, volume: START_VOLUME })
/** What is heard of a stem by itself, for the scope. */
export const stemNode = (id: string) => engine.listen(id)
const peaks = new Map<string, () => readonly number[]>()
/** How loud a stem is now. */
export function stemPeaks(id: string): () => readonly number[] {
  const known = peaks.get(id) ?? peaksOf(engine.listen(id))
  peaks.set(id, known)
  return known
}
const log = createLog()
/** The audio files as they came, by the id of their stem, to be saved again. */
const sources = new Map<string, Blob>()
/** What tones were cut from, by id, to cut them again. */
const toneSources = new Map<string, { file: string; blob: Blob }>()
const WARNING = { color: LOG_WARNING }

/** The volume of everything, also for notes that are tried out. */
let loudness = START_VOLUME
/** New loops are no longer than this, whatever the length of the music. */
const NEW_LOOP_BARS = 4
/** Loops made here begin at this volume, so that several together don't get too loud. */
export const LOOP_VOLUME = 0.7

const inWords = (error: unknown) => (error instanceof Error ? error.message : String(error))

const loops = createLoops(engine, sources, (id, error) => log.add(`"${id}" can't be made: ${inWords(error)}`, WARNING))

/** Ends the notes that are tried out now. */
let hush = () => {}
/** At least this much of a note is heard after it has faded in, however short it is. */
const TRY_SECONDS = 0.25

/** Plays some notes at once, to hear what they are, instead of those before. */
function tryNotes(instrument: Instrument, pitches: readonly number[], seconds: number) {
  const held = Math.max(seconds, instrument.attack + TRY_SECONDS)
  trySounds(pitches.map((pitch) => renderNote(instrument, pitch, held, engine.context.sampleRate)))
}

/** A note that is held for longer than this dies away. */
const HOLD_SECONDS = 6
/** The sounds of held notes, so that a key that is pressed again answers at once. */
const heldSounds = new WeakMap<Instrument, Map<number, AudioBuffer>>()

/** Plays a note until the function it returns is called, along with any others. */
function holdNote(instrument: Instrument, pitch: number): () => void {
  const context = engine.context as AudioContext
  void context.resume()
  const known = heldSounds.get(instrument) ?? new Map<number, AudioBuffer>()
  heldSounds.set(instrument, known)
  let buffer = known.get(pitch)
  if (!buffer) {
    // Without a held volume it is over by itself.
    const held = instrument.sustain > 0 ? HOLD_SECONDS : instrument.attack + instrument.decay
    const sound = renderNote(instrument, pitch, held, context.sampleRate)
    buffer = context.createBuffer(2, sound[0].length, context.sampleRate)
    for (const channel of [0, 1] as const) buffer.getChannelData(channel).set(sound[channel])
    known.set(pitch, buffer)
  }
  const source = context.createBufferSource()
  source.buffer = buffer
  const gain = context.createGain()
  gain.gain.value = loudness * LOOP_VOLUME
  source.connect(gain).connect(output)
  source.onended = () => gain.disconnect()
  source.start()
  return () => {
    const now = context.currentTime
    // At a quarter of its time, a fade of this kind is as far as that of the synth halfway.
    gain.gain.setTargetAtTime(0, now, Math.max(0.005, instrument.release / 4))
    source.stop(now + Math.max(0.05, instrument.release * 2))
  }
}

/** Plays one note of a loop with its effect, as it is there. */
function tryNote(pattern: Pattern, note: Note, grid: Grid) {
  trySounds([renderPatternNote(pattern, note, grid, engine.context.sampleRate)], note.volume)
}

function trySounds(sounds: readonly Stereo[], volume = 1) {
  const context = engine.context as AudioContext
  void context.resume()
  hush()
  const frames = sounds[0]?.[0].length
  if (!frames) return
  const buffer = context.createBuffer(2, frames, context.sampleRate)
  for (const sound of sounds) {
    sound.forEach((side, channel) => {
      const data = buffer.getChannelData(channel)
      side.forEach((value, i) => (data[i] = (data[i] ?? 0) + value))
    })
  }
  const source = context.createBufferSource()
  source.buffer = buffer
  const gain = context.createGain()
  // Several are as loud together as they are in a loop.
  gain.gain.value = volume * loudness * LOOP_VOLUME * (sounds.length > 1 ? 0.7 : 1)
  source.connect(gain).connect(output)
  source.onended = () => gain.disconnect()
  source.start()
  hush = () => {
    const now = context.currentTime
    gain.gain.setTargetAtTime(0, now, 0.01)
    source.stop(now + 0.07)
  }
}

/** One channel of a sound, with the others mixed in, to cut a tone from. */
function sourceOf(id: string, name: string, buffer: AudioBuffer): Source {
  const samples = new Float32Array(buffer.length)
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    buffer.getChannelData(channel).forEach((value, i) => (samples[i] = (samples[i] ?? 0) + value / buffer.numberOfChannels))
  }
  return { id, name, samples, sampleRate: buffer.sampleRate }
}

/** Keeps a sound that a tone is cut from. Returns its id, which is the same for the same sound. */
function keepSource(file: string, blob: Blob): string {
  for (const [id, known] of toneSources) if (known.blob === blob || (known.file === file && known.blob.size === blob.size)) return id
  const id = uniqueId(file.replace(/\.\w+$/, ''), toneSources.keys())
  toneSources.set(id, { file, blob })
  return id
}

function describe({ stems, section }: Changes, { stems: all }: Bench): string {
  const now = engine.context.currentTime
  const when = (at: number) => (at - now > 0.005 ? `in ${(at - now).toFixed(1)} s` : 'now')
  const parts = stems.map(({ stem, to, at }) => {
    const found = all.find(({ id }) => id === stem)
    const name = found ? stemLabel(found) : stem
    return `${name} to ${Math.round(to * 100)}% ${when(at)}`
  })
  if (section) {
    const names = all.filter(({ plays }) => section.to === (plays === 'always' ? plays : `area-${plays}`)).map(stemLabel)
    parts.push(names.length > 0 ? `${names.join(' + ')} ${when(section.at)}` : `silence ${when(section.at)}`)
  }
  return parts.join(', ') || 'nothing changes'
}

/** How a file is heard while loops are cut out of it: from this second on, in so many bars. */
export interface Cutting {
  from: number
  bars: number
}

/** Where the music plays from, for the editors. */
export interface Transport {
  /** In beats from the start. */
  caret: number
  /** The part that repeats, or null for all of it. */
  range: BeatRange | null
  onSeek(beat: number): void
  onRange(range: BeatRange): void
}

const ALL_HEARD: Listening = { muted: new Set(), soloed: new Set() }

export function useBench() {
  const [bench, setBench] = useState<Bench>(EMPTY_BENCH)
  const [inside, setInside] = useState<ReadonlySet<Area>>(new Set())
  const [loading, setLoading] = useState(false)
  /** The bench as it was last saved or opened. */
  const [saved, setSaved] = useState(bench)
  /** What is to replace this project, once the user agrees to lose what is there. */
  const [waiting, setWaiting] = useState<File | 'new' | null>(null)
  /** The loop or arrangement that is on the screen. */
  const [editing, setEditing] = useState<string | null>(null)
  const [withOthers, setWithOthers] = useState(true)
  const [listening, setListening] = useState<Listening>(ALL_HEARD)
  /** The drums of one kit that are heard alone. */
  const [drumSolo, setDrumSolo] = useState<{ id: string; drums: ReadonlySet<number> }>({ id: '', drums: new Set() })
  const [caret, setCaret] = useState(0)
  const [range, setRange] = useState<BeatRange | null>(null)
  const shown = bench.stems.find((stem) => stem.id === editing)
  const edited = shown && isMade(shown) ? shown : undefined
  const editedId = edited?.id
  /** The file that loops are cut out of, or one of those loops. */
  const cutFrom = shown && !isMade(shown) ? shown : undefined
  const cutAsset = cutFrom && assetOf(cutFrom)
  const [cutting, setCutting] = useState<Cutting>({ from: 0, bars: 1 })
  // An arrangement has the others in it.
  const hearOthers = withOthers && !edited?.arrangement
  const unsaved = bench !== saved && (bench.stems.length > 0 || bench.credits.trim() !== '')

  useEffect(
    () => {
      const heard = listenedBench(bench, listening)
      engine.setCue(benchCue(
        cutAsset !== undefined ? cuttingBench(heard, cutAsset, cutting.from, cutting.bars) : editedId === undefined ? heard : editingBench(heard, editedId, hearOthers),
      ))
    },
    [bench, listening, editedId, hearOthers, cutAsset, cutting],
  )
  useEffect(() => {
    const pattern = bench.stems.find(({ id }) => id === drumSolo.id)?.pattern
    loops.update(bench, pattern && drumSolo.drums.size > 0 ? new Map([[drumSolo.id, soloDrums(pattern, drumSolo.drums)]]) : undefined)
  }, [bench, drumSolo])

  const change = (part: Partial<Bench>) => setBench((old) => withDurations({ ...old, ...part }))
  const changeStem = (id: string, part: Partial<Omit<BenchStem, 'id'>>) =>
    setBench((old) => ({ ...old, stems: old.stems.map((stem) => (stem.id === id ? { ...stem, ...part } : stem)) }))

  /** Back to the whole loop, from its start. Music that plays goes on where it is. */
  function forgetPlace() {
    setCaret(0)
    setRange(null)
    engine.setRange(null)
  }

  /** Shows a loop or arrangement, or the bench with null. A place in one means nothing in another. */
  function show(id: string | null) {
    forgetPlace()
    setEditing(id)
    setDrumSolo({ id: '', drums: new Set() })
    // What is worked on has to be heard.
    if (id === null) return
    setListening(({ muted, soloed }) => ({ muted: new Set([...muted].filter((one) => one !== id)), soloed: soloed.has(id) ? soloed : new Set() }))
  }

  /** After an edit that may have made it shorter than the place that was chosen. */
  function keepPlace(bars: number) {
    if (Math.max(caret + 1e-6, range?.to ?? 0) > bars * bench.beatsPerBar) forgetPlace()
  }

  /** Adds stems that are made here. Returns the ids. */
  function addLoops(all: readonly ({ name: string } & ({ pattern: Pattern } | { arrangement: Arrangement }))[], grid: Partial<Bench> = {}): string[] {
    const taken = takenIds(bench)
    // Where nothing plays by itself yet, such as after cutting loops out of a file, the first one is heard at once.
    const before = bench.stems.some(({ plays }) => plays !== 'never' && plays !== 'arrangement') ? bench.stems.length : 0
    const added = all.map(({ name, ...made }, i): BenchStem => {
      const id = uniqueId(name, taken)
      taken.push(id)
      return { id, name, duration: 0, volume: 'pattern' in made ? LOOP_VOLUME : 1, plays: defaultPlays(before + i), echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB, ...made }
    })
    setBench((old) => {
      const stems = [...old.stems, ...added]
      const bars = Math.max(old.stems.length === 0 ? 1 : old.bars, ...all.map((one) => ('pattern' in one ? one.pattern : one.arrangement).bars))
      return withDurations({ ...old, ...grid, bars, areas: areasFor(stems, old.areas), stems })
    })
    return added.map(({ id }) => id)
  }

  async function add(files: readonly { name: string; input: Blob }[], grid: Partial<Bench> = {}) {
    setLoading(true)
    const timed = { ...bench, ...grid }
    const taken = takenIds(bench)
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
          // At another tempo that isn't a number of bars, and then it is worked out again when the tempo is set.
          const marked = await loopSecondsOf(input)
          const loop = marked === null ? null : fitLength(timed, marked)
          const own = loop && Math.abs(loop.offBy) <= OFF_BY ? loop.bars : undefined
          return { id, name, duration, own, ...fitLength(timed, duration, own) }
        } catch (error) {
          log.add(`${name} can't be used: ${inWords(error)}`, WARNING)
          return null
        }
      }),
    )
    const good = added.filter((one) => one !== null)
    for (const { name, duration, bars, offBy, hasTail } of good) {
      log.add(`${name}: ${duration.toFixed(3)} s, ${bars} bars at ${timed.bpm} BPM`)
      if (hasTail) {
        log.add(`${name}: the last ${offBy.toFixed(2)} s are taken for its tail. If that is wrong, set the BPM. To use only parts of it: Edit > Create loop from audio.`)
      } else if (Math.abs(offBy) > OFF_BY) {
        log.add(`${name} is ${Math.abs(offBy).toFixed(2)} s shorter than that. Is the BPM right? Find BPM shows which ones fit.`, WARNING)
      }
    }
    setBench((old) => {
      const stems = [
        ...old.stems,
        ...good.map(({ id, name, duration, own }, i) => ({ id, name, file: name, duration, ...(own === undefined ? {} : { bars: own }), volume: 1, plays: defaultPlays(old.stems.length + i), echo: DEFAULT_ECHO, reverb: DEFAULT_REVERB })),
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

  function copyStem(id: string) {
    const stem = bench.stems.find((one) => one.id === id)
    if (stem) setBench((old) => withCopy(old, id, uniqueId(stemLabel(stem), takenIds(old))))
  }

  /** Empties the engine, for another project. */
  function clear() {
    engine.stop()
    engine.reset()
    setInside(new Set())
    setListening(ALL_HEARD)
    show(null)
    for (const id of takenIds(bench)) {
      engine.removeAudio(id)
      loops.forget(id)
    }
    sources.clear()
    toneSources.clear()
  }

  async function open(file: File) {
    setLoading(true)
    try {
      const { project, audio, isOld } = await unpackProject(file)
      const cutFrom = await unpackSources(file, project)
      // Everything is tried before anything is replaced, so a bad file costs nothing.
      const buffers = await Promise.all(
        [...audio].map(async ([id, blob]) => [id, await engine.context.decodeAudioData(await blob.arrayBuffer())] as const),
      )
      const next = projectBench(project, new Map(buffers.map(([id, { duration }]) => [id, duration])))
      clear()
      for (const [id, blob] of audio) sources.set(id, blob)
      for (const { id, file } of project.sources ?? []) toneSources.set(id, { file, blob: cutFrom.get(id) as Blob })
      await Promise.all(buffers.map(([id, buffer]) => engine.setAudio(id, buffer)))
      // In a file without a known length, the tail is mixed into the start. It is written again.
      // So are those of an older studio, where the same settings sounded a little different.
      if (!isOld) for (const { id, file } of project.assets) if (project.cues[0]?.stems.some((stem) => stem.id === id && stem.bars)) loops.opened(next, id, file)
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

  /** Those that the project has a file of. An arrangement is only mixed when it is asked for as a file. */
  const loopIds = () => bench.stems.filter(({ pattern }) => pattern).map(({ id }) => id)

  const project = () => benchProject(bench, loops.endings, new Map([...toneSources].map(([id, { file }]) => [id, file])))

  async function save() {
    setLoading(true)
    try {
      await loops.writeFiles(loopIds())
      const name = fileName(PROJECT_EXTENSION)
      download(name, await packProject(project(), sources, new Map(usedSources(bench).map((id) => [id, toneSources.get(id)?.blob as Blob]))))
      setSaved(bench)
      log.add(`saved as ${name}, in your downloads`)
    } catch (error) {
      log.add(`It can't be saved: ${inWords(error)}`, WARNING)
    }
    setLoading(false)
  }

  /** One loop as a file of its own. */
  async function saveLoop(id: string, format: FileFormat, isWrapped: boolean) {
    setLoading(true)
    try {
      const { file, ending } = await loops.fileOf(id, format, isWrapped)
      const stem = bench.stems.find((one) => one.id === id)
      const name = uniqueFileName(`${stem ? stemLabel(stem) : 'loop'}${ending}`, [])
      download(name, file)
      log.add(`saved the loop as ${name}, in your downloads${format === 'ogg' && ending !== '.ogg' ? '. This browser can\'t write ogg' : ''}`)
    } catch (error) {
      log.add(`The loop can't be saved: ${inWords(error)}`, WARNING)
    }
    setLoading(false)
  }

  async function exportSettings() {
    setLoading(true)
    try {
      // Which also settles what their files are called.
      await loops.writeFiles(loopIds())
      const name = fileName(SETTINGS_EXTENSION)
      download(name, new Blob([serializeProject(project())], { type: 'application/json' }))
      log.add(`exported as ${name}, without the audio. To open it here again, save the project too.`)
    } catch (error) {
      log.add(`It can't be exported: ${inWords(error)}`, WARNING)
    }
    setLoading(false)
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
    exportSettings: () => void exportSettings(),
    openProject: () => pickFiles('.zip', false, ([file]) => file && replaceOrAsk(file)),
    inside,
    loading,
    log,
    change,
    changeStem,

    listening,
    toggleMute: (id: string) => setListening((old) => ({ ...old, muted: withSolo(old.muted, id, true) })),
    toggleSolo: (id: string, isMore: boolean) => setListening((old) => ({ ...old, soloed: withSolo(old.soloed, id, isMore) })),
    /** The drums that are heard alone in the kit that is edited. */
    drumSolo: drumSolo.drums,
    toggleDrumSolo: (id: string, drum: number, isMore: boolean) => setDrumSolo((old) => ({ id, drums: withSolo(old.id === id ? old.drums : new Set<number>(), drum, isMore) })),

    /** The stem on the screen of notes, if any. */
    edited,
    edit: show,
    /** The file on the screen where loops are cut out of it, if any, or the loop that was opened there. */
    cutFrom,
    /** How that file is heard. */
    cutting,
    setCutting(next: Cutting) {
      keepPlace(next.bars)
      setCutting(next)
    },
    /** One channel of a file, to be looked at. */
    async loadFile(asset: string): Promise<Source> {
      const blob = sources.get(asset)
      if (!blob) throw new Error('its audio is missing')
      return sourceOf(asset, asset, await engine.context.decodeAudioData(await blob.arrayBuffer()))
    },
    /** A loop out of the file of a stem. Returns its id. */
    createCut(of: string, from: number, bars: number): string {
      const stem = bench.stems.find((one) => one.id === of)
      const id = uniqueId(`${stem?.file?.replace(/\.\w+$/, '') ?? 'audio'} loop`, takenIds(bench))
      const next = withCut(bench, of, { id, from, bars })
      const added = next.stems.find((one) => one.id === id)
      if (added) log.add(`made "${added.name}", ${bars} ${bars === 1 ? 'bar' : 'bars'} long. New arrangement (A) puts loops together.`)
      for (const { id: other, plays } of bench.stems) {
        if (plays !== 'never' && next.stems.find((one) => one.id === other)?.plays === 'never') log.add(`${stem ? stemLabel(stem) : of} itself is set to never play now, as the loops are made of it.`)
      }
      setBench(next)
      return id
    },
    moveCut: (id: string, from: number, bars: number) => setBench((old) => withDurations({
      ...old, bars: Math.max(old.bars, bars), stems: old.stems.map((stem) => (stem.id === id ? { ...stem, from, bars } : stem)),
    })),
    transport: {
      caret,
      range,
      onSeek(beat: number) {
        setCaret(beat)
        setRange(null)
        engine.setRange(null)
        engine.seek(beat)
      },
      onRange(next: BeatRange) {
        setCaret(next.from)
        setRange(next)
        engine.seek(next.from)
        engine.setRange(next)
      },
    } satisfies Transport,
    withOthers,
    setWithOthers,
    tryNotes,
    tryNote,
    holdNote,
    /** `isWrapped`: its tail is mixed into its start, and not after its last bar. */
    saveLoop: (id: string, format: FileFormat, isWrapped: boolean) => void saveLoop(id, format, isWrapped),
    /** Where the loop of a file ends. Undefined: worked out from its length. */
    setLoopBars: (id: string, bars: number | undefined) => setBench((old) => withLoopBars(old, id, bars)),
    /** Every stem gets the echo and the room of this one. */
    shareEffects: (id: string) => setBench((old) => shareEffects(old, id)),

    /** A sound to cut a tone from, which is kept: a file, a stem, or one that was kept before. */
    async loadSource(from: SourceChoice): Promise<Source> {
      const kept = async (file: string, blob: Blob, name = file) => sourceOf(keepSource(file, blob), name, await engine.context.decodeAudioData(await blob.arrayBuffer()))
      if ('file' in from) return kept(from.file.name, from.file)
      if ('source' in from) {
        const source = toneSources.get(from.source)
        if (!source) throw new Error('its audio is missing')
        return kept(source.file, source.blob)
      }
      const stem = bench.stems.find(({ id }) => id === from.stem)
      if (stem && isMade(stem)) await loops.writeFiles([stem.id])
      const blob = stem && sources.get(assetOf(stem))
      if (!stem || !blob) throw new Error('its audio is missing')
      return kept(uniqueFileName(isMade(stem) ? `${stemLabel(stem)}${loops.endings.get(stem.id) ?? ''}` : (stem.file ?? stem.name), []), blob, stemLabel(stem))
    },

    changePattern(id: string, pattern: Pattern) {
      keepPlace(pattern.bars)
      setBench((old) => withDurations({
        ...old,
        bars: Math.max(old.bars, pattern.bars),
        stems: old.stems.map((stem) => (stem.id === id ? { ...stem, pattern } : stem)),
      }))
    },

    changeArrangement(id: string, arrangement: Arrangement) {
      keepPlace(arrangement.bars)
      setBench((old) => withDurations({
        ...old,
        bars: Math.max(old.bars, arrangement.bars),
        stems: old.stems.map((stem) => (stem.id === id ? { ...stem, arrangement } : stem)),
      }))
    },

    /** An empty arrangement as long as the music, and on the screen at once. */
    newArrangement() {
      const names = bench.stems.map(({ name }) => name)
      const [id] = addLoops([{ name: uniqueFileName('Arrangement', names), arrangement: createArrangement(bench.bars) }])
      if (id) show(id)
    },

    /** A new loop without notes, in the key of the last one, and on the screen at once. */
    newLoop(preset: Preset) {
      const last = bench.stems.filter((stem) => stem.pattern && !stem.pattern.drums).at(-1)?.pattern
      const bars = bench.stems.length === 0 ? NEW_LOOP_BARS : Math.min(NEW_LOOP_BARS, bench.bars)
      const pattern = createPattern(preset, { bars, ...(last ? { root: last.root, scale: last.scale } : {}) })
      const names = bench.stems.map(({ name }) => name)
      const [id] = addLoops([{ name: uniqueFileName(preset.name, names), pattern }])
      if (id) show(id)
    },

    copyStem,

    removeStem(id: string) {
      const stem = bench.stems.find((one) => one.id === id)
      const next = withoutStem(bench, id)
      // The screen of its file stays open, as long as anything else is made of that.
      if (id === editing) setEditing((stem && !isMade(stem) && next.stems.find((one) => assetOf(one) === assetOf(stem))?.id) || null)
      // A file stays as long as anything is made of it.
      if (stem && !next.stems.some((one) => assetOf(one) === assetOf(stem))) {
        for (const one of [id, assetOf(stem)]) {
          engine.removeAudio(one)
          loops.forget(one)
          sources.delete(one)
        }
      }
      setBench((old) => withoutStem(old, id))
    },

    pickFiles: () => pickFiles('audio/*', true, addFiles),

    addDemo() {
      addLoops(demoLoops(), bench.stems.length === 0 ? { bpm: 110, beatsPerBar: 4 } : {})
      log.add('added four loops made with the synth. Edit shows their notes.')
    },

    /** `countIn`: so many beats of a click come first. */
    play(countIn = 0) {
      engine.seek(caret)
      engine.start({ countIn })
    },
    stop: () => engine.stop(),
    setVolume(volume: number) {
      loudness = volume
      engine.setVolume(volume)
    },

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

/** The beats played so far, counted from the start of the loop, or null when nothing plays. */
export const playedBeats = (beatsPerBar: number): number | null => playedNow(beatsPerBar).beats

/** A click on every beat while the music plays. */
export const setClick = (isOn: boolean) => engine.setClick(isOn ? CLICK_VOLUME : 0)

/** The same, with the time by the clock of the audio, and how many beats of a count-in are left. */
export function playedNow(beatsPerBar: number): { beats: number | null; time: number; countIn: number } {
  const { position, bars, time, countIn } = engine.snapshot()
  return { countIn: countIn ?? 0, beats: position && (position.loop * bars + position.bar) * beatsPerBar + position.beat + position.phase, time }
}

/** How loud a drum of a loop is now, by its sound alone: the kit is one recording to the engine. */
export function drumLevel(id: string, drum: number, { bpm, beatsPerBar }: Grid): number {
  const levels = loops.levels(id)?.[drum]
  const { beats, countIn } = playedNow(beatsPerBar)
  if (!levels || beats === null || countIn > 0) return 0
  return levels[Math.floor(((beats * 60) / bpm) * DRUM_LEVEL_RATE) % levels.length] ?? 0
}

export interface LiveStem {
  /** From 0 to METER_STEPS. */
  level: number
  target: number
  /** Whether an arrangement gives it nothing to play in this bar. */
  resting: boolean
  /** Beats until a waiting change begins, or null. */
  wait: number | null
}
export interface Live {
  playing: boolean
  bar: number
  beat: number
  /** The beats of a count-in that are left, with the one that sounds. Null when the music plays. */
  countIn: number | null
  /** The length of the loop that plays. */
  bars: number
  stems: Readonly<Record<string, LiveStem>>
}

export const METER_STEPS = 20

function readLive(bpm: number): Live {
  const { playing, position, stems, time, bars, countIn } = engine.snapshot()
  const beat = beatSeconds({ bpm, beatsPerBar: 1 })
  return {
    playing,
    bar: position?.bar ?? 0,
    beat: position?.beat ?? 0,
    countIn: countIn === null ? null : Math.ceil(countIn),
    bars,
    stems: Object.fromEntries(
      [...stems].map(([id, { value, target, pending, resting }]) => [
        id,
        { level: resting ? 0 : Math.round(value * METER_STEPS), target, resting, wait: pending && Math.ceil((pending.at - time) / beat) },
      ]),
    ),
  }
}

/** Which step of a loop plays now, or null. */
export function useStep(pattern: Pick<Pattern, 'bars' | 'stepsPerBeat'>, beatsPerBar: number): number | null {
  const [step, setStep] = useState<number | null>(null)
  const { bars, stepsPerBeat } = pattern
  useEffect(() => {
    let frame = 0
    const look = () => {
      const beats = playedBeats(beatsPerBar)
      setStep(beats === null ? null : Math.floor(beats * stepsPerBeat) % (bars * beatsPerBar * stepsPerBeat))
      frame = requestAnimationFrame(look)
    }
    look()
    return () => cancelAnimationFrame(frame)
  }, [bars, stepsPerBeat, beatsPerBar])
  return step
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
