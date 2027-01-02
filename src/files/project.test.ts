import { describe, expect, it } from 'vitest'
import { addRule, addSection, addState, addStem, createCue } from '../model/ops.ts'
import { parseProject, PROJECT_VERSION, serializeProject, uniqueFileName, type Project } from '../model/project.ts'
import { createPattern, cutTone, changeInstrument, PRESETS, setDrumMuted } from '../synth/index.ts'
import { packProject, unpackProject, unpackSources } from './projectFile.ts'
import { readZip, writeZip } from './zip.ts'

let cue = addSection(createCue({ id: 'crypt', name: 'Crypt ♪' }), { name: 'a', bars: 4 })
cue = addStem(addStem(cue, { name: 'x', assetId: 'x', section: 'a' }), { name: 'y', assetId: 'y', volume: 0.5 })
cue = { ...addState(cue, { name: 'base', section: 'a', mix: { y: 0.3 } }), initial: 'base' }
cue = addRule(cue, { on: 'enter', off: 'leave', target: '1', state: 'base', priority: 2 })
const project: Project = { assets: [{ id: 'x', file: 'x é.ogg' }, { id: 'y', file: 'y.ogg' }], cues: [cue] }
const audio = new Map([['x', new Blob(['sound of x'])], ['y', new Blob(['sound of y'])]])
const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())
/** Where these bytes, given as a text of them, are in the data. */
const find = (data: Uint8Array, bytes: string) => String.fromCharCode(...data).indexOf(bytes)
const broken = (change: (json: Record<string, never>) => unknown) => () => {
  const json = JSON.parse(serializeProject(project))
  change(json)
  parseProject(JSON.stringify(json))
}

describe('project.json', () => {
  it('comes back the same', () => {
    expect(parseProject(serializeProject(project))).toEqual(project)
  })
  it('keeps stems that are cut out of one sound', () => {
    const cut = { ...project, cues: [addStem(addStem(cue, { name: 'one', assetId: 'x', from: 1.25, bars: 2 }), { name: 'two', assetId: 'x', from: 0, bars: 4 })] }
    expect(parseProject(serializeProject(cut))).toEqual(cut)
    expect(() => serializeProject({ ...project, cues: [addStem(cue, { name: 'one', assetId: 'x', from: 1 })] })).toThrow(/how many bars/)
    expect(() => serializeProject({ ...project, cues: [addStem(cue, { name: 'one', assetId: 'x', from: -1, bars: 1 })] })).toThrow(/0 seconds or later/)
  })
  it('says what is wrong with another file', () => {
    expect(() => parseProject('hello')).toThrow(/JSON/)
    expect(() => parseProject('{}')).toThrow(/not an undersong project/)
    expect(broken((json) => Object.assign(json, { version: PROJECT_VERSION + 1 }))).toThrow(/newer/)
    expect(broken((json) => Object.assign(json, { version: 1 }))).toThrow(/older/)
    expect(broken((json: any) => delete json.cues[0].bpm)).toThrow('The project, cues 1 has no number "bpm"')
    expect(broken((json: any) => (json.cues[0].states[0].mix.y = 'loud'))).toThrow(/mix has no number "y"/)
    expect(broken((json: any) => (json.cues[0].rules[0].quantize = 'soon'))).toThrow(/unknown timing/)
    expect(broken((json: any) => json.assets.pop())).toThrow(/uses the sound "y"/)
    expect(broken((json: any) => (json.assets[0].file = '../x.ogg'))).toThrow(/can't be a file name/)
    expect(broken((json: any) => (json.assets[0].file = 'Y.ogg'))).toThrow(/Two sounds/)
  })
  it('reads version 2, where noise took the place of the waves and a room had a tone', () => {
    const pattern = createPattern(PRESETS.find(({ id }) => id === 'drums'))
    const own: Project = { ...project, assets: [{ ...project.assets[0]!, pattern }, ...project.assets.slice(1)] }
    const json = JSON.parse(serializeProject(own))
    json.version = 2
    const old = json.assets[0].pattern
    for (const { instrument } of old.drums) for (const key of ['waves', 'noiseAttack', 'noiseDecay', 'noiseSustain', 'noiseRelease']) delete instrument[key]
    delete old.reverb.highCut
    old.reverb.tone = 0.7
    const read = parseProject(JSON.stringify(json)).assets[0]!.pattern!
    expect(read.reverb.highCut).toBe(4300)
    read.drums!.forEach(({ instrument }, i) => {
      const { waves, ...rest } = pattern.drums![i]!.instrument
      expect(instrument).toMatchObject(rest)
      expect(instrument.waves).toBeCloseTo(waves, 9)
    })
    for (const [tone, hertz] of [[0.1, 300], [0.65, 3407], [1, 20_000]]) {
      old.reverb.tone = tone
      expect(parseProject(JSON.stringify(json)).assets[0]!.pattern!.reverb.highCut).toBe(hertz)
    }
  })
  it('keeps an echo in seconds, and a drum that is muted', () => {
    const plain = setDrumMuted(createPattern(PRESETS.find(({ id }) => id === 'drums')), 1, true)
    const pattern = { ...plain, echo: { ...plain.echo, seconds: 0.004 } }
    const own: Project = { ...project, assets: [{ ...project.assets[0]!, pattern }, ...project.assets.slice(1)] }
    expect(parseProject(serializeProject(own))).toEqual(own)
    expect(() => serializeProject({ ...own, assets: [{ ...own.assets[0]!, pattern: { ...pattern, echo: { ...pattern.echo, seconds: 4 } } }, own.assets[1]!] })).toThrow(/seconds/)
  })
  it('makes file names that are safe and free', () => {
    expect(uniqueFileName('a/b:c.ogg', [])).toBe('a_b_c.ogg')
    expect(uniqueFileName('Drums.ogg', ['drums.ogg', 'drums-2.ogg'])).toBe('Drums-3.ogg')
    expect(uniqueFileName('..', [])).toBe('audio')
  })
})

describe('the project file', () => {
  it('comes back the same, with its audio', async () => {
    const back = await unpackProject(await packProject(project, audio))
    expect(back.project).toEqual(project)
    expect(await back.audio.get('x')!.text()).toBe('sound of x')
    expect(await back.audio.get('y')!.text()).toBe('sound of y')
  })
  it('refuses missing or damaged audio, and other files', async () => {
    await expect(packProject(project, new Map())).rejects.toThrow(/missing/)
    const bytes = await bytesOf(await packProject(project, audio))
    bytes[find(bytes, 'sound of x')] = 0
    await expect(unpackProject(new Blob([bytes]))).rejects.toThrow(/x é.ogg.*checksum/)
    await expect(unpackProject(new Blob(['no zip at all, but long enough']))).rejects.toThrow(/not a zip/)
    await expect(unpackProject(await writeZip(new Map([['a', new Blob(['a'])]])))).rejects.toThrow(/project\.json/)
  })
  it('keeps what a tone was cut from apart from the music', async () => {
    const cut = { start: 0.1, seconds: 0.02, fit: false }
    const tone = { ...cutTone(new Float32Array(8000).map((_, i) => Math.sin(i / 5)), 8000, cut, 'voice'), cut: { ...cut, source: 'voice' } }
    const pattern = changeInstrument(createPattern(PRESETS.find(({ id }) => id === 'pluck')), { wave: 'own', tone })
    const own: Project = { ...project, assets: [{ ...project.assets[0]!, pattern }, ...project.assets.slice(1)], sources: [{ id: 'voice', file: 'voice.wav' }] }
    const file = await packProject(own, audio, new Map([['voice', new Blob(['la'])]]))
    const back = await unpackProject(file)
    expect(back.project).toEqual(own)
    expect([...back.audio.keys()]).toEqual(project.assets.map(({ id }) => id))
    expect(await (await unpackSources(file, back.project)).get('voice')!.text()).toBe('la')
    expect(() => serializeProject({ ...own, sources: [] })).toThrow(/was cut from/)
  })
  it('has the credits as a text file, which counts when it was edited', async () => {
    const credits = 'Music by Someone ♪\nCC BY 4.0'
    const file = await packProject({ ...project, credits }, audio)
    const files = await readZip(file)
    expect(new TextDecoder().decode(await files.get('CREDITS.txt')!())).toBe(credits)
    expect((await unpackProject(file)).project.credits).toBe(credits)
    expect(parseProject(serializeProject({ ...project, credits })).credits).toBe(credits)

    const edited = new Map<string, Blob>()
    for (const [name, read] of files) edited.set(name, new Blob([await read()]))
    edited.set('CREDITS.txt', new Blob(['By hand\r\nin Notepad']))
    expect((await unpackProject(await writeZip(edited))).project.credits).toBe('By hand\nin Notepad')
    expect((await readZip(await packProject({ ...project, credits: ' \n' }, audio))).has('CREDITS.txt')).toBe(false)
  })
  it('reads compressed files too', async () => {
    const content = new Blob(['again and again and again and again'])
    const packed = await new Response(content.stream().pipeThrough(new CompressionStream('deflate-raw'))).blob()
    const CENTRAL = 'PK\u0001\u0002'
    const plain = await bytesOf(await writeZip(new Map([['a', content]])))
    const checksum = new DataView(plain.buffer).getUint32(find(plain, CENTRAL) + 16, true)
    // Turn a stored entry into a compressed one: method, checksum and full size in the central record.
    const zip = await bytesOf(await writeZip(new Map([['a', packed]])))
    const view = new DataView(zip.buffer, find(zip, CENTRAL))
    view.setUint16(10, 8, true)
    view.setUint32(16, checksum, true)
    view.setUint32(24, content.size, true)
    const read = async () => new TextDecoder().decode(await (await readZip(new Blob([zip]))).get('a')!())
    expect(await read()).toBe(await content.text())
    view.setUint32(24, 5, true)
    await expect(read()).rejects.toThrow(/longer/)
  })
})
