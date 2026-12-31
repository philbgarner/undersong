// Works out the sound of loops and compositions, so that the screen doesn't stop meanwhile.
import type { Stereo } from '../../src/index.ts'
import { mixComposition, renderPattern } from '../../src/synth/index.ts'
import type { Answer, Job, Question } from './renderLoop.ts'

const worker = self as unknown as Worker

const make = (job: Job): Stereo =>
  job.kind === 'pattern'
    ? renderPattern(job.pattern, job.grid, job.sampleRate)
    : mixComposition(job.composition, job.grid, job.sampleRate, job.ingredients, job.effects)

worker.onmessage = ({ data }: MessageEvent<Question>) => {
  const { id } = data
  let answer: Answer
  try {
    answer = { id, sound: make(data) }
  } catch (error) {
    answer = { id, error: error instanceof Error ? error.message : String(error) }
  }
  worker.postMessage(answer, 'sound' in answer ? answer.sound.map(({ buffer }) => buffer as ArrayBuffer) : [])
}
