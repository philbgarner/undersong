// Where all sound of the studio comes together: the music and the notes that are tried out. Meters and the scope listen here.
export const context = new AudioContext()
export const output = context.createGain()
// Both sides, also of a sound that has only one.
output.channelCount = 2
output.channelCountMode = 'explicit'
output.connect(context.destination)

/** Longer than a frame of the screen takes, so that no peak is missed. */
const PEAK_SAMPLES = 2048

/** The highest sample of each side since a moment ago. */
export function peaksOf(node: AudioNode): () => readonly number[] {
  const splitter = context.createChannelSplitter(2)
  const sides = [0, 1].map((side) => {
    const ear = context.createAnalyser()
    ear.fftSize = PEAK_SAMPLES
    splitter.connect(ear, side)
    return ear
  })
  // A sound with one side is on both.
  const both = context.createGain()
  both.channelCount = 2
  both.channelCountMode = 'explicit'
  node.connect(both).connect(splitter)
  const samples = new Float32Array(PEAK_SAMPLES)
  return () => sides.map((ear) => {
    ear.getFloatTimeDomainData(samples)
    let most = 0
    for (const one of samples) most = Math.max(most, Math.abs(one))
    return most
  })
}

export const masterPeaks = peaksOf(output)
