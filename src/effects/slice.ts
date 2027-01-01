// A loop that is cut out of a longer recording.

/** Just before its end, the loop fades to what comes before its start in the recording, so that it repeats without a click. In seconds. */
const SEAM = 0.005

/** `seconds` of a sound from the time `from` on, as a loop, one array per channel. After the end of the sound it is silent. */
export function sliceLoop(channels: readonly Float32Array[], sampleRate: number, from: number, seconds: number): Float32Array<ArrayBuffer>[] {
  const length = seconds * sampleRate
  const frames = Math.ceil(length - 1e-3)
  const first = Math.round(from * sampleRate)
  const fade = Math.min(SEAM * sampleRate, length / 2)
  return channels.map((channel) => {
    const out = new Float32Array(frames)
    out.set(channel.subarray(first, first + frames))
    for (let i = Math.max(0, Math.floor(length - fade)); i < frames; i++) {
      const share = Math.max(0, 1 - (length - i) / fade)
      out[i] = (out[i] as number) * (1 - share) + (channel[Math.round(first + i - length)] ?? 0) * share
    }
    return out
  })
}
