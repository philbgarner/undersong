import { expect, it } from 'vitest'
import { automation, laneTarget, laneValue, retarget, steadyLane } from './lane.ts'

const rising = retarget(steadyLane(0), 1, 0, 2, 1)

it('waits, then goes in a line', () => {
  expect([1, 2, 2.5, 3, 9].map((time) => laneValue(rising, time))).toEqual([0, 0, 0.5, 1, 1])
})

it('going back before it began cancels it', () => {
  expect(retarget(rising, 0, 1, 2, 1)).toEqual(steadyLane(0))
})

it('turns round halfway without a jump', () => {
  const back = retarget(rising, 0, 2.5, 2.5, 1)
  expect(laneValue(back, 2.5)).toBe(0.5)
  expect(laneValue(back, 3)).toBe(0.25)
})

it('the same target keeps the earlier time', () => {
  expect(retarget(rising, 1, 1, 4, 1).pending?.at).toBe(2)
  expect(retarget(rising, 1, 1, 1.5, 1).pending?.at).toBe(1.5)
})

it('a ramp cut off by the next one is automated up to where it got', () => {
  const lane = retarget(retarget(steadyLane(0), 1, 0, 0, 4), 0, 1, 2, 1)
  expect(laneTarget(lane)).toBe(0)
  expect(automation(lane, 1)).toEqual([
    { kind: 'set', value: 0.25, time: 1 },
    { kind: 'ramp', value: 0.5, time: 2 },
    { kind: 'set', value: 0.5, time: 2 },
    { kind: 'ramp', value: 0, time: 3 },
  ])
})
