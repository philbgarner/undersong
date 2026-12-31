// What rings on past the last bar of a loop. In a file it comes after that bar, so that the first time around has none of it.

/** Under this, nothing can be heard any more. */
const SILENT = 1e-4

/** Of two sounds that are the same but for what an ogg file loses, the difference has no more than this part of the energy. */
const SAME = 0.1

/**
 * Whether what comes after the loop is only its start again. Firefox plays an ogg file up to the end of its last packet, which is
 * filled up with that. Taken for a tail, the start would be heard twice.
 */
function goesOn(channels: readonly Float32Array[], round: number): boolean {
  const end = Math.round(round)
  let [energy, difference] = [0, 0]
  for (const channel of channels) {
    for (let i = end; i < channel.length; i++) {
      const [now, before] = [channel[i] as number, channel[i - end] as number]
      energy += now * now
      difference += (now - before) ** 2
    }
  }
  return difference <= energy * SAME
}

/**
 * What a sound that goes on past its loop adds to every round of it but the first, one array per channel. `round` is the length of
 * the loop in samples, which needn't be whole. Null when there is nothing to hear.
 */
export function tailRing(channels: readonly Float32Array[], round: number): Float32Array[] | null {
  if (goesOn(channels, round)) return null
  let most = 0
  const rings = channels.map((channel) => {
    const ring = new Float32Array(Math.ceil(round - 1e-3))
    // A tail can be longer than its loop. Then it is there more than once.
    for (let n = 1; Math.round(n * round) < channel.length; n++) {
      const from = Math.round(n * round)
      const count = Math.min(ring.length, channel.length - from, Math.round((n + 1) * round) - from)
      for (let i = 0; i < count; i++) ring[i] = (ring[i] as number) + (channel[from + i] as number)
    }
    for (const value of ring) most = Math.max(most, Math.abs(value))
    return ring
  })
  return most < SILENT ? null : rings
}

/** Takes off the silence at the end, but never anything of the first `least` samples. */
export function withoutSilence<T extends readonly Float32Array[]>(channels: T, least: number): T {
  let end = channels[0]?.length ?? 0
  while (end > least && channels.every((channel) => Math.abs(channel[end - 1] as number) < SILENT)) end--
  return channels.map((channel) => channel.slice(0, end)) as unknown as T
}
