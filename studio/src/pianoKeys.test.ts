import { expect, it } from 'vitest'
import { keyPitch, PIANO_KEYS, startAt } from './pianoKeys.ts'
import { readValue } from './sound.ts'

it('plays the notes of a piano', () => {
  expect(PIANO_KEYS.filter(({ isBlack }) => !isBlack).map(({ label, up }) => `${label}${up}`).join(' ')).toBe("A0 S2 D4 F5 G7 H9 J11 K12 L14 ;16 '17")
  expect(PIANO_KEYS.map(({ up }) => up)).toEqual(PIANO_KEYS.map((_, i) => i))
  expect([startAt(33), startAt(60), startAt(127)]).toEqual([24, 60, 108])
  expect([keyPitch(PIANO_KEYS[17]!, 60, null), keyPitch(PIANO_KEYS[17]!, 120, null)]).toEqual([77, null])
  expect([keyPitch(PIANO_KEYS[6]!, 60, 7), keyPitch(PIANO_KEYS[7]!, 60, 7)]).toEqual([6, null])
})

it('reads values as they are typed, in the unit that is shown', () => {
  expect(readValue('0', '-2 st')).toBe(0)
  expect(readValue('50', '20%')).toBe(0.5)
  expect(readValue('120', '3 ms')).toBeCloseTo(0.12)
  expect(readValue('1.5 s', '3 ms')).toBe(1.5)
  expect(readValue('2,5khz', '300 Hz')).toBe(2500)
  expect([readValue('', '1 s'), readValue('loud', '1 s'), readValue('5 miles', '1 s')]).toEqual([null, null, null])
})
