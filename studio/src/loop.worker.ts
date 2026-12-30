// Works out the sound of loops, so that the screen doesn't stop meanwhile.
import { renderPattern } from '../../src/synth/index.ts'
import type { Answer, Question } from './renderLoop.ts'

const worker = self as unknown as Worker

worker.onmessage = ({ data: { id, pattern, grid, sampleRate } }: MessageEvent<Question>) => {
  let answer: Answer
  try {
    answer = { id, sound: renderPattern(pattern, grid, sampleRate) }
  } catch (error) {
    answer = { id, error: error instanceof Error ? error.message : String(error) }
  }
  worker.postMessage(answer, 'sound' in answer ? answer.sound.map(({ buffer }) => buffer as ArrayBuffer) : [])
}
