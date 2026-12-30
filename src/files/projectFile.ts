import { parseProject, serializeProject, type Project } from '../model/project.ts'
import { readZip, writeZip } from './zip.ts'

const PROJECT = 'project.json'
const AUDIO = 'audio/'

/** What a project file is best called. */
export const PROJECT_EXTENSION = '.undersong.zip'
/** The same for the text of serializeProject on its own: the project without its audio. */
export const SETTINGS_EXTENSION = '.undersong.json'

/** One file with the project and all its audio. `audio` has the bytes of each asset, by id. */
export async function packProject(project: Project, audio: ReadonlyMap<string, Blob>): Promise<Blob> {
  const files = new Map([[PROJECT, new Blob([serializeProject(project)], { type: 'application/json' })]])
  for (const { id, file } of project.assets) {
    const blob = audio.get(id)
    if (!blob) throw new Error(`The audio of "${file}" is missing`)
    files.set(AUDIO + file, blob)
  }
  return writeZip(files)
}

/** Reads what packProject made. Throws, saying what is wrong, when anything is missing or damaged. */
export async function unpackProject(blob: Blob): Promise<{ project: Project; audio: Map<string, Blob> }> {
  const files = await readZip(blob)
  const json = files.get(PROJECT)
  if (!json) throw new Error(`This is not an undersong project: it has no ${PROJECT}`)
  const project = parseProject(new TextDecoder().decode(await json()))
  const audio = new Map<string, Blob>()
  for (const { id, file } of project.assets) {
    const read = files.get(AUDIO + file)
    if (!read) throw new Error(`The audio of "${file}" is missing`)
    audio.set(id, new Blob([await read()]))
  }
  return { project, audio }
}
