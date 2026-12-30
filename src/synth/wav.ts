/** A WAV file with 16 bits per sample, for browsers that can't write ogg. */
export function wavFile(channels: readonly Float32Array[], sampleRate: number): Blob {
  const frames = channels[0]?.length ?? 0
  const count = channels.length
  const view = new DataView(new ArrayBuffer(44 + frames * count * 2))
  const word = (at: number, text: string) => [...text].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)))
  word(0, 'RIFF')
  view.setUint32(4, 36 + frames * count * 2, true)
  word(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, count, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * count * 2, true)
  view.setUint16(32, count * 2, true)
  view.setUint16(34, 16, true)
  word(36, 'data')
  view.setUint32(40, frames * count * 2, true)
  channels.forEach((channel, c) => {
    for (let i = 0; i < frames; i++) {
      const value = Math.max(-1, Math.min(1, channel[i] as number))
      view.setInt16(44 + (i * count + c) * 2, Math.round(value * 32767), true)
    }
  })
  return new Blob([view], { type: 'audio/wav' })
}
