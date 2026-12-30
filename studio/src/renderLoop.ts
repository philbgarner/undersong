import type { Grid, Stereo } from '../../src/index.ts'
import type { Pattern } from '../../src/synth/index.ts'

export interface Question {
  id: number
  pattern: Pattern
  grid: Grid
  sampleRate: number
}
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

/** The sound of a pattern, worked out beside the page. */
export function renderLoop(pattern: Pattern, { bpm, beatsPerBar }: Grid, sampleRate: number): Promise<Stereo> {
  worker ??= startWorker()
  const id = count++
  const question: Question = { id, pattern, grid: { bpm, beatsPerBar }, sampleRate }
  worker.postMessage(question)
  return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }))
}
