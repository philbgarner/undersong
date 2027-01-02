import type { Grid, Stereo } from '../../src/index.ts'
import type { Arrangement, Ingredient, Pattern } from '../../src/synth/index.ts'

/** What the worker is to make: a loop from notes, or a mix of other sounds. `tail`: played once, with what rings on after its last bar. */
export type Job = { grid: Grid; sampleRate: number; tail?: boolean } & (
  | { kind: 'pattern'; pattern: Pattern }
  | { kind: 'arrangement'; arrangement: Arrangement; ingredients: ReadonlyMap<string, Ingredient> }
)
/** What was made. For a loop from notes also the first time around, when nothing rings on from the end of the loop yet. */
export interface Made {
  loop: Stereo
  first?: Stereo
  /** How loud each drum of a kit is over the loop, for its meter. */
  levels?: Float32Array[]
}
export type Question = Job & { id: number }
export type Answer = { id: number; sound: Made } | { id: number; error: string }

let worker: Worker | null = null
let count = 0
const waiting = new Map<number, { resolve(sound: Made): void; reject(error: Error): void }>()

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
export function render(job: Job): Promise<Made> {
  worker ??= startWorker()
  const id = count++
  const question: Question = { ...job, id }
  worker.postMessage(question)
  return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }))
}
