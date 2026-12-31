// Writes what is played on the piano into the loop, while that plays.
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { performedNote, type Note } from '../../src/synth/index.ts'
import { playedNow } from './useBench.ts'

/** Rounds that begin closer to each other than this are the same one. In seconds. */
const SAME_ROUND = 0.2

/** A key that is held, or was, and isn't written yet. */
interface Take {
  id: number
  pitch: number
  /** When it went down: in steps of the loop, and by the clock of the audio. */
  begin: number
  at: number
  isHeld: boolean
  /** As it is so far. */
  note: Note
}

interface RecorderOptions {
  /** Recording is on, and the loop plays. */
  isOn: boolean
  bpm: number
  beatsPerBar: number
  stepsPerBeat: number
  /** The steps of the whole loop. */
  total: number
  /** The steps that repeat. */
  part: { from: number; to: number }
  /** A drum is only hit. */
  isDrums: boolean
  /** What has the same `round` was played in one round, to be undone together. */
  onWrite(notes: readonly Note[], round: string): void
}

export function useRecorder({ isOn, bpm, beatsPerBar, stepsPerBeat, total, part, isDrums, onWrite }: RecorderOptions) {
  const [takes, setTakes] = useState<readonly Take[]>([])
  const count = useRef(0)
  /** When the round of the last note began. */
  const round = useRef({ id: 0, at: -Infinity })
  const stepSeconds = 60 / bpm / stepsPerBeat

  const noteOf = ({ pitch, begin, at }: Pick<Take, 'pitch' | 'begin' | 'at'>, time: number) =>
    performedNote(pitch, begin, isDrums ? begin : begin + (time - at) / stepSeconds, part)

  const write = (done: readonly Take[]) => {
    const [first] = done
    if (!first) return
    const early = Math.max(0, Math.round(first.begin)) - first.note.step
    const began = first.at - (first.begin - early) * stepSeconds
    if (Math.abs(began - round.current.at) > SAME_ROUND) round.current = { id: round.current.id + 1, at: began }
    onWrite(done.map(({ note }) => note), `round-${round.current.id}`)
  }

  /** Lets held notes grow, and writes those that are over. Returns whether anything changed. */
  const look = useEffectEvent((): boolean => {
    const { time } = playedNow(beatsPerBar)
    // Written before the playhead is past it, a note would be heard once more in this round.
    const isOver = ({ begin, at, isHeld, note }: Take) => !isOn || (!isHeld && begin + (time - at) / stepSeconds >= Math.max(0, Math.round(begin)) + note.length)
    const done = takes.filter(isOver)
    if (done.length > 0) {
      write(done)
      setTakes((old) => old.filter(({ id }) => !done.some((one) => one.id === id)))
      return true
    }
    if (!takes.some((take) => take.isHeld && noteOf(take, time).length !== take.note.length)) return false
    setTakes((old) => old.map((take) => (take.isHeld ? { ...take, note: noteOf(take, time) } : take)))
    return true
  })
  useEffect(() => {
    if (takes.length === 0) return
    let frame = 0
    const next = () => {
      // After a change this begins anew, with what is there then.
      if (!look()) frame = requestAnimationFrame(next)
    }
    frame = requestAnimationFrame(next)
    return () => cancelAnimationFrame(frame)
  }, [takes, isOn])

  return {
    /** Those that are not in the loop yet, to be shown there already. */
    notes: useMemo(() => takes.map(({ note }) => note), [takes]),
    /** A key went down. The function it returns is for when it comes up. */
    begin(pitch: number): () => void {
      const { beats, time: at, countIn } = playedNow(beatsPerBar)
      // While it is counted in, only a key that comes a little early is meant for the first step.
      if (!isOn || beats === null || countIn * stepsPerBeat > 0.5) return () => {}
      const key = { id: count.current++, pitch, begin: ((beats * stepsPerBeat) % total) - countIn * stepsPerBeat, at }
      setTakes((old) => [...old, { ...key, isHeld: true, note: noteOf(key, at) }])
      return () => {
        const { time } = playedNow(beatsPerBar)
        setTakes((old) => old.map((take) => (take.id === key.id ? { ...take, isHeld: false, note: noteOf(take, time) } : take)))
      }
    },
    /** Writes everything now, before the loop is closed. */
    finish() {
      write(takes)
      setTakes([])
    },
  }
}
