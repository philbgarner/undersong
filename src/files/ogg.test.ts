import { expect, it } from 'vitest'
import { oggOpus } from './ogg.ts'

const packets = (count: number, size: number) => Array.from({ length: count }, (_, i) => new Uint8Array(size).fill(i))
const read = async (file: Blob) => {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const view = new DataView(bytes.buffer)
  const pages: { flags: number; frames: number; number: number; size: number }[] = []
  for (let at = 0; at < bytes.length; ) {
    expect(new TextDecoder().decode(bytes.subarray(at, at + 4))).toBe('OggS')
    const count = bytes[at + 26] as number
    const size = bytes.subarray(at + 27, at + 27 + count).reduce((sum, one) => sum + one, 0)
    pages.push({ flags: bytes[at + 5] as number, frames: Number(view.getBigUint64(at + 6, true)), number: view.getUint32(at + 18, true), size })
    at += 27 + count + size
  }
  return pages
}

// What browsers make of the files is measured by check:audio.
it('writes the pages and where the sound ends', async () => {
  const pages = await read(oggOpus(packets(60, 255), 2, 4152, 51_000))
  expect(pages.map(({ number }) => number)).toEqual([0, 1, 2, 3])
  expect(pages.map(({ flags }) => flags)).toEqual([2, 0, 0, 4])
  expect(pages.map(({ frames }) => frames)).toEqual([0, 0, 48_000, 55_152])
  // 58 packets are enough for that, so the last two are left out.
  expect(pages.map(({ size }) => size).slice(2)).toEqual([50 * 255, 8 * 255])
})

it('refuses too little audio', () => {
  expect(() => oggOpus(packets(2, 10), 1, 312, 4000)).toThrow('too little')
})
