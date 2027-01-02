// Holds a wave still: every picture of it begins where it goes up through zero, and at the one of those places that looks most like
// the picture before.

/** How many points of the picture are compared. */
const POINTS = 96

/** Where in `samples` a picture of `length` samples begins. `last` is the one before. */
export function steadyStart(samples: Float32Array, length: number, last: Float32Array | null): number {
  const end = samples.length - length
  if (end <= 0) return 0
  let loudest = 0
  for (const one of samples) loudest = Math.max(loudest, Math.abs(one))
  // A little noise about zero isn't a crossing.
  const least = loudest * 0.05
  let best = end
  let bestOff = Infinity
  let wasLow = false
  for (let i = end; i > 0; i--) {
    // From the newest to the oldest, so a crossing comes after what is above zero.
    const value = samples[i] as number
    if (value > least) wasLow = true
    const before = samples[i - 1] as number
    if (!wasLow || before >= 0 || value < 0) continue
    wasLow = false
    if (!last) return i
    let off = 0
    for (let p = 0; p < POINTS; p++) {
      const at = Math.floor((p * length) / POINTS)
      off += Math.abs((samples[i + at] as number) - (last[Math.floor((p * last.length) / POINTS)] as number))
    }
    if (off < bestOff) {
      best = i
      bestOff = off
    }
  }
  return best
}
