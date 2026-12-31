import type { Grid, Stereo } from '../../src/index.ts'
import type { Composition, Ingredient, Pattern } from '../../src/synth/index.ts'
import type { Bench } from './bench.ts'

/** What the worker is to make: a loop from notes, or a mix of other sounds. */
export type Job = { grid: Grid; sampleRate: number } & (
  | { kind: 'pattern'; pattern: Pattern }
  | { kind: 'composition'; composition: Composition; ingredients: ReadonlyMap<string, Ingredient>; effects: Pick<Bench, 'echo' | 'reverb'> }
)
export type Question = Job & { id: number }
export type Answer = { id: number; sound: Stereo } | { id: number; error: string }

let worker: Worker | null = null
let count = 0
const waiting = new Map<number, { resolve(sound: Stereo): void; reject(error: Error): void }>()

function startWorker(): Worker {
  const started = new Worker(new URL('./loop.worker.ts', import.meta.url), { type: 'module' })
  started.onmessage = ({ data }: MessageEvent<Answer>) => {
    const asked = waiting.get(data.id)
    waiting.delete(data.id)
    if ('sound' in data) asked?.resolve(data.sound)
    else asked?.reject(new Error(data.error))
  }
  started.onerror = () => {
    for (const { reject } of waiting.values()) reject(new Error('The synth could not be started'))
    waiting.clear()
    started.terminate()
    worker = null
  }
  return started
}

/** Worked out beside the page, so that the screen doesn't stop meanwhile. */
export function render(job: Job): Promise<Stereo> {
  worker ??= startWorker()
  const id = count++
  const question: Question = { ...job, id }
  worker.postMessage(question)
  return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }))
}
