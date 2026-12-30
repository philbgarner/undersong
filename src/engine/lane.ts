// The volume of one stem over time: a ramp that has begun, and at most one that is still to come. All of it is worked
// out here instead of read back from the AudioParam, so a change that is waiting can be cancelled or replaced.

interface Ramp {
  from: number
  to: number
  start: number
  duration: number
}

export interface Pending {
  to: number
  /** When it begins. */
  at: number
  duration: number
}

export interface Lane {
  ramp: Ramp
  pending: Pending | null
}

/** One step for an AudioParam: jump to a value, or go there in a line from the step before. */
export interface AutomationStep {
  kind: 'set' | 'ramp'
  value: number
  time: number
}

export const steadyLane = (value: number): Lane => ({ ramp: { from: value, to: value, start: 0, duration: 0 }, pending: null })

function rampValue({ from, to, start, duration }: Ramp, time: number): number {
  if (time >= start + duration) return to
  if (time <= start) return from
  return from + ((to - from) * (time - start)) / duration
}

/** The same lane, with a pending ramp that has begun by `now` made the current one. */
export function settle(lane: Lane, now: number): Lane {
  const { ramp, pending } = lane
  if (!pending || pending.at > now) return lane
  const { to, at, duration } = pending
  return { ramp: { from: rampValue(ramp, at), to, start: at, duration }, pending: null }
}

export const laneValue = (lane: Lane, time: number) => rampValue(settle(lane, time).ramp, time)

/** Whether nothing changes any more after `time`. */
export const laneDone = ({ ramp, pending }: Lane, time: number) => !pending && time >= ramp.start + ramp.duration

/** Where it is going in the end. */
export const laneTarget = (lane: Lane) => (lane.pending ?? lane.ramp).to

/**
 * Go to another volume at the time `at`, instead of any change still waiting. Going back to where it already is, or is
 * heading, only cancels what was waiting.
 */
export function retarget(lane: Lane, to: number, now: number, at: number, duration: number): Lane {
  const { ramp, pending } = settle(lane, now)
  if (to === ramp.to) return { ramp, pending: null }
  if (pending && pending.to === to && pending.at <= at) return { ramp, pending }
  return settle({ ramp, pending: { to, at, duration } }, now)
}

/** The steps that make an AudioParam follow the lane from `now` on. */
export function automation(lane: Lane, now: number): AutomationStep[] {
  const { ramp, pending } = settle(lane, now)
  const steps: AutomationStep[] = [{ kind: 'set', value: rampValue(ramp, now), time: now }]
  const end = Math.min(ramp.start + ramp.duration, pending?.at ?? Infinity)
  if (end > now) steps.push({ kind: 'ramp', value: rampValue(ramp, end), time: end })
  if (pending) {
    steps.push({ kind: 'set', value: rampValue(ramp, pending.at), time: pending.at })
    steps.push({ kind: 'ramp', value: pending.to, time: pending.at + pending.duration })
  }
  return steps
}
