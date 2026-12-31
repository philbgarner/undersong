// Works out the sound of loops and arrangements, so that the screen doesn't stop meanwhile.
import { mixArrangement, renderRounds } from '../../src/synth/index.ts'
import type { Answer, Job, Made, Question } from './renderLoop.ts'

const worker = self as unknown as Worker

const make = (job: Job): Made =>
  job.kind === 'pattern'
    ? renderRounds(job.pattern, job.grid, job.sampleRate)
    : { loop: mixArrangement(job.arrangement, job.grid, job.sampleRate, job.ingredients) }

worker.onmessage = ({ data }: MessageEvent<Question>) => {
  const { id } = data
  let answer: Answer
  try {
    answer = { id, sound: make(data) }
  } catch (error) {
    answer = { id, error: error instanceof Error ? error.message : String(error) }
  }
  worker.postMessage(answer, 'sound' in answer ? [...answer.sound.loop, ...(answer.sound.first ?? [])].map(({ buffer }) => buffer as ArrayBuffer) : [])
}
