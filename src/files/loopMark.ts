// Where a file says that its loop ends. wavFile and encodeLoop write it, and so do some music programs.

/** A page of an ogg file, which holds its headers, isn't larger. */
const HEAD_BYTES = 65_536

const textAt = (view: DataView, at: number) =>
  at + 4 <= view.byteLength ? String.fromCharCode(...Array.from({ length: 4 }, (_, i) => view.getUint8(at + i))) : ''

function wavLoop(view: DataView): number | null {
  let rate = 0
  let loop: number | null = null
  // A chunk has a name, its size, and as many bytes, up to an even number.
  for (let at = 12; at + 8 <= view.byteLength; at += 8 + view.getUint32(at + 4, true) + (view.getUint32(at + 4, true) % 2)) {
    const name = textAt(view, at)
    if (name === 'fmt ' && at + 16 <= view.byteLength) rate = view.getUint32(at + 12, true)
    // One that begins later in the file isn't a loop as it is meant here.
    if (name === 'smpl' && at + 60 <= view.byteLength && view.getUint32(at + 36, true) > 0 && view.getUint32(at + 52, true) === 0) loop = view.getUint32(at + 56, true) + 1
  }
  return loop !== null && rate > 0 ? loop / rate : null
}

function oggLoop(view: DataView): number | null {
  // Every byte as one letter, to find the headers in it.
  const head = new TextDecoder('latin1').decode(new Uint8Array(view.buffer, 0, Math.min(HEAD_BYTES, view.byteLength)))
  const [, length] = /LOOPLENGTH=(\d+)/i.exec(head) ?? []
  const [, start = '0'] = /LOOPSTART=(\d+)/i.exec(head) ?? []
  const vorbis = head.indexOf('\x01vorbis')
  const rate = head.includes('OpusHead') ? 48_000 : vorbis >= 0 && vorbis + 16 <= view.byteLength ? view.getUint32(vorbis + 12, true) : 0
  return length !== undefined && Number(length) > 0 && Number(start) === 0 && rate > 0 ? Number(length) / rate : null
}

/** How many seconds the loop of a WAV or ogg file has, from its start. What comes after it is its tail. Null when the file doesn't say. */
export async function loopSecondsOf(file: Blob): Promise<number | null> {
  const view = new DataView(await file.arrayBuffer())
  const kind = textAt(view, 0)
  return kind === 'RIFF' && textAt(view, 8) === 'WAVE' ? wavLoop(view) : kind === 'OggS' ? oggLoop(view) : null
}
