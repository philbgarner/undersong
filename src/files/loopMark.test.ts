import { expect, it } from 'vitest'
import { wavFile } from '../synth/wav.ts'
import { loopSecondsOf } from './loopMark.ts'
import { oggOpus } from './ogg.ts'

it('reads where a loop ends, as it was written', async () => {
  const sound = [new Float32Array(1000), new Float32Array(1000)]
  for (const bits of [16, 24] as const) expect(await loopSecondsOf(wavFile(sound, 8000, bits, 800))).toBe(0.1)
  // An odd number of bytes of sound has one more after it.
  expect(await loopSecondsOf(wavFile([new Float32Array(999)], 8000, 24, 800))).toBe(0.1)
  const packets = Array.from({ length: 60 }, () => new Uint8Array(10))
  expect(await loopSecondsOf(oggOpus(packets, 2, 4152, 51_000, 48_000))).toBe(1)
})

it('says nothing about files that do not', async () => {
  expect(await loopSecondsOf(wavFile([new Float32Array(10)], 8000))).toBeNull()
  for (const text of ['', 'RIFF', 'OggS', 'ID3 and so on']) expect(await loopSecondsOf(new Blob([text]))).toBeNull()
  const damaged = await wavFile([new Float32Array(100)], 8000, 16, 80).slice(0, 280).arrayBuffer()
  expect(await loopSecondsOf(new Blob([damaged]))).toBeNull()
})
