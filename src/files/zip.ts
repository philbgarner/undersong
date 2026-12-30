// Zip files, as far as a project needs them: written without compression, as audio files are compressed already, and read
// with or without it, in case someone zipped the project again.

const LOCAL = 0x04034b50
const CENTRAL = 0x02014b50
const END = 0x06054b50
const UTF8 = 0x0800
/** 1980-01-01, the earliest there is: the same project always gives the same file. */
const DATE = 0x0021
const LIMIT = 0xffffffff

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** Little-endian numbers of 2 or 4 bytes, one after the other. */
function record(...values: readonly (readonly [size: 2 | 4, value: number])[]): Uint8Array<ArrayBuffer> {
  const view = new DataView(new ArrayBuffer(values.reduce((sum, [size]) => sum + size, 0)))
  let at = 0
  for (const [size, value] of values) {
    if (size === 2) view.setUint16(at, value, true)
    else view.setUint32(at, value, true)
    at += size
  }
  return new Uint8Array(view.buffer)
}

export async function writeZip(files: ReadonlyMap<string, Blob>): Promise<Blob> {
  const parts: BlobPart[] = []
  const central: BlobPart[] = []
  let offset = 0
  let centralSize = 0
  if (files.size > 0xfffe) throw new Error('Too many files for one project file')
  for (const [name, blob] of files) {
    const path = new TextEncoder().encode(name)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    // Version, flags, no compression, time, date, checksum, both sizes, name length, no extra field.
    const common = [
      [2, 20], [2, UTF8], [2, 0], [2, 0], [2, DATE], [4, crc32(bytes)], [4, bytes.length], [4, bytes.length], [2, path.length], [2, 0],
    ] as const
    const header = record([4, LOCAL], ...common)
    const entry = record([4, CENTRAL], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset])
    parts.push(header, path, blob)
    central.push(entry, path)
    offset += header.length + path.length + bytes.length
    centralSize += entry.length + path.length
    if (offset + centralSize > LIMIT) throw new Error('The audio is too big for one project file, which holds up to 4 GB')
  }
  const end = record([4, END], [2, 0], [2, 0], [2, files.size], [2, files.size], [4, centralSize], [4, offset], [2, 0])
  return new Blob([...parts, ...central, end], { type: 'application/zip' })
}

async function inflate(bytes: Uint8Array<ArrayBuffer>, size: number): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(size)
  let at = 0
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (at + value.length > size) {
      await reader.cancel()
      throw new Error('longer than it says')
    }
    out.set(value, at)
    at += value.length
  }
  if (at !== size) throw new Error('shorter than it says')
  return out
}

/** The files in a zip, by name. Each is only read, and checked, when it is asked for. */
export async function readZip(blob: Blob): Promise<Map<string, () => Promise<Uint8Array<ArrayBuffer>>>> {
  const buffer = await blob.arrayBuffer()
  const view = new DataView(buffer)
  const broken = () => new Error('This is not a zip file, or it is damaged')
  // The end record is the last thing in the file, but for a comment of up to 64 KB.
  let end = buffer.byteLength - 22
  while (end >= 0 && end >= buffer.byteLength - 22 - 0xffff && view.getUint32(end, true) !== END) end--
  if (end < 0 || view.getUint32(end, true) !== END) throw broken()

  const files = new Map<string, () => Promise<Uint8Array<ArrayBuffer>>>()
  try {
    let at = view.getUint32(end + 16, true)
    for (let left = view.getUint16(end + 10, true); left > 0; left--) {
      if (view.getUint32(at, true) !== CENTRAL) throw broken()
      const [flags, method] = [view.getUint16(at + 8, true), view.getUint16(at + 10, true)]
      const [crc, packed, size] = [view.getUint32(at + 16, true), view.getUint32(at + 20, true), view.getUint32(at + 24, true)]
      const [nameLength, extra, comment] = [view.getUint16(at + 28, true), view.getUint16(at + 30, true), view.getUint16(at + 32, true)]
      const local = view.getUint32(at + 42, true)
      const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLength))
      files.set(name, async () => {
        const fail = (why: string) => new Error(`"${name}" in the zip can't be read: ${why}`)
        if (flags & 1) throw fail('it has a password')
        if (method !== 0 && method !== 8) throw fail('unknown compression')
        try {
          const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
          const raw = new Uint8Array(buffer, start, packed)
          const bytes = method === 0 ? raw.slice() : await inflate(raw, size)
          if (crc32(bytes) !== crc) throw new Error('its checksum is wrong')
          return bytes
        } catch (error) {
          throw fail(error instanceof Error ? error.message : 'it is damaged')
        }
      })
      at += 46 + nameLength + extra + comment
    }
  } catch {
    throw broken()
  }
  return files
}
