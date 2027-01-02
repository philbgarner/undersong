import { parseProject, PROJECT_VERSION, serializeProject, type Project, type SoundSource } from '../model/project.ts'
import { readZip, writeZip } from './zip.ts'

const PROJECT = 'project.json'
const AUDIO = 'audio/'
/** What tones were cut from. A game can leave it out. */
const SOURCES = 'sources/'
const CREDITS = 'CREDITS.txt'

/** What a project file is best called. */
export const PROJECT_EXTENSION = '.undersong.zip'
/** The same for the text of serializeProject on its own: the project without its audio. */
export const SETTINGS_EXTENSION = '.undersong.json'

/**
 * One file with the project, all its audio, and its credits as a text file for people to read. `audio` has the bytes of each asset, by
 * id, and `sources` those of the project's sources.
 */
export async function packProject(project: Project, audio: ReadonlyMap<string, Blob>, sources: ReadonlyMap<string, Blob> = new Map()): Promise<Blob> {
  const files = new Map([[PROJECT, new Blob([serializeProject(project)], { type: 'application/json' })]])
  if (project.credits?.trim()) files.set(CREDITS, new Blob([project.credits], { type: 'text/plain' }))
  const add = (folder: string, all: readonly SoundSource[], blobs: ReadonlyMap<string, Blob>) => {
    for (const { id, file } of all) {
      const blob = blobs.get(id)
      if (!blob) throw new Error(`The audio of "${file}" is missing`)
      files.set(folder + file, blob)
    }
  }
  add(AUDIO, project.assets, audio)
  add(SOURCES, project.sources ?? [], sources)
  return writeZip(files)
}

/**
 * Reads what packProject made. Throws, saying what is wrong, when anything is missing or damaged. `isOld`: an older version wrote it, so a
 * loop made from notes can sound a little different than its file.
 */
export async function unpackProject(blob: Blob): Promise<{ project: Project; audio: Map<string, Blob>; isOld: boolean }> {
  const files = await readZip(blob)
  const json = files.get(PROJECT)
  if (!json) throw new Error(`This is not an undersong project: it has no ${PROJECT}`)
  const read = async (get: () => Promise<Uint8Array<ArrayBuffer>>) => new TextDecoder().decode(await get())
  const text = await read(json)
  const project = parseProject(text)
  const isOld = (JSON.parse(text) as { version: number }).version < PROJECT_VERSION
  // Someone may have edited the text file, so it counts for more than the copy in the project.
  const credits = files.get(CREDITS)
  if (credits) project.credits = (await read(credits)).replace(/\r\n?/g, '\n')
  return { project, audio: await readSounds(files, AUDIO, project.assets), isOld }
}

/** The project's sources, by id, from the same file. Only an editor needs them. */
export const unpackSources = async (blob: Blob, { sources = [] }: Project): Promise<Map<string, Blob>> => readSounds(await readZip(blob), SOURCES, sources)

async function readSounds(files: Awaited<ReturnType<typeof readZip>>, folder: string, all: readonly SoundSource[]): Promise<Map<string, Blob>> {
  const sounds = new Map<string, Blob>()
  for (const { id, file } of all) {
    const sound = files.get(folder + file)
    if (!sound) throw new Error(`The audio of "${file}" is missing`)
    sounds.set(id, new Blob([await sound()]))
  }
  return sounds
}
