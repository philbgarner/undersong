// Three stems made on the spot, so that the studio has something to play without anyone's music. 120 BPM, 4 bars.

const SECONDS = 8
const EIGHTH = 0.25

type Voice = (time: number, frequency: number) => number

const pluck: Voice = (t, f) => (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t)) * Math.exp(-t * 5)
const soft: Voice = (t, f) => (Math.sin(2 * Math.PI * f * t) + 0.15 * Math.sin(6 * Math.PI * f * t)) * Math.min(1, t * 40) * Math.exp(-t * 2.5)
const kick: Voice = (t) => Math.sin(2 * Math.PI * (45 * t + 5 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 9)
const hat: Voice = (t) => (Math.random() * 2 - 1) * 0.25 * Math.exp(-t * 60)

/** Notes as [eighth, frequency, voice]. */
type Note = readonly [number, number, Voice]

const each = (step: number, from: number, voice: Voice): Note[] =>
  Array.from({ length: Math.ceil((32 - from) / step) }, (_, i) => [from + i * step, 0, voice] as const)

const ROOTS = [55, 43.65, 65.41, 49]
const TUNE = [440, 0, 523.25, 587.33, 659.25, 0, 587.33, 523.25, 440, 0, 0, 349.23, 392, 440, 0, 0]

const NOTES: Readonly<Record<string, { notes: Note[]; volume: number }>> = {
  drums: { volume: 0.5, notes: [...each(2, 0, kick), ...each(2, 1, hat)] },
  bass: {
    volume: 0.35,
    notes: ROOTS.flatMap((root, bar) => [0, 3, 6].map((eighth): Note => [bar * 8 + eighth, root * 2, pluck])),
  },
  tune: {
    volume: 0.22,
    notes: [...TUNE, ...TUNE].flatMap((frequency, eighth): Note[] => (frequency ? [[eighth, frequency, soft]] : [])),
  },
}

export function demoTones(sampleRate: number): { name: string; buffer: AudioBuffer }[] {
  return Object.entries(NOTES).map(([name, { notes, volume }]) => {
    const length = SECONDS * sampleRate
    const data = new Float32Array(length)
    for (const [eighth, frequency, voice] of notes) {
      const start = Math.round(eighth * EIGHTH * sampleRate)
      // What rings on past the end goes to the beginning, so the loop has no seam.
      for (let i = 0; i < sampleRate * 1.5; i++) {
        const at = (start + i) % length
        data[at] = (data[at] ?? 0) + voice(i / sampleRate, frequency) * volume
      }
    }
    const buffer = new AudioBuffer({ length, numberOfChannels: 1, sampleRate })
    buffer.copyToChannel(data, 0)
    return { name: `demo ${name}`, buffer }
  })
}
