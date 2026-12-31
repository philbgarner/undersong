/** The chunk that samplers read: one loop, from the start. */
const LOOP_CHUNK = 8 + 60

/** A WAV file: nothing is lost in it, but it is large. With `loopFrames` it says where its loop ends, and its tail begins. */
export function wavFile(channels: readonly Float32Array[], sampleRate: number, bits: 16 | 24 = 16, loopFrames?: number): Blob {
  const size = bits / 8
  const most = 2 ** (bits - 1) - 1
  const frames = channels[0]?.length ?? 0
  const count = channels.length
  const data = frames * count * size
  // A chunk begins on an even byte.
  const end = 44 + data + (data % 2)
  const view = new DataView(new ArrayBuffer(end + (loopFrames === undefined ? 0 : LOOP_CHUNK)))
  const word = (at: number, text: string) => [...text].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)))
  word(0, 'RIFF')
  view.setUint32(4, view.byteLength - 8, true)
  word(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, count, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * count * size, true)
  view.setUint16(32, count * size, true)
  view.setUint16(34, bits, true)
  word(36, 'data')
  view.setUint32(40, data, true)
  if (loopFrames !== undefined) {
    word(end, 'smpl')
    view.setUint32(end + 4, LOOP_CHUNK - 8, true)
    // How long a sample is, in ns, and the note it is of: C4. Then one loop, up to and with its last sample.
    view.setUint32(end + 16, Math.round(1e9 / sampleRate), true)
    view.setUint32(end + 20, 60, true)
    view.setUint32(end + 36, 1, true)
    view.setUint32(end + 56, loopFrames - 1, true)
  }
  channels.forEach((channel, c) => {
    for (let i = 0; i < frames; i++) {
      const value = Math.round(Math.max(-1, Math.min(1, channel[i] as number)) * most)
      const at = 44 + (i * count + c) * size
      if (bits === 16) view.setInt16(at, value, true)
      else {
        view.setUint8(at, value & 0xff)
        view.setInt16(at + 1, value >> 8, true)
      }
    }
  })
  return new Blob([view], { type: 'audio/wav' })
}
