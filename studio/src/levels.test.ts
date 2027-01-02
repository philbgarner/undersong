import { describe, expect, it } from 'vitest'
import { levelPlace, nextLevel, SILENT } from './levels.ts'

describe('a level meter', () => {
  it('goes by dB, from silence to full', () => {
    expect([0, 0.001, 1, 2].map(levelPlace)).toEqual([0, 0, 1, 1])
    expect(levelPlace(0.5)).toBeCloseTo(1 - 6.02 / 54, 3)
  })

  it('jumps up, falls slowly and holds its peak for a moment', () => {
    const loud = nextLevel(SILENT, 0.9, 1)
    const soon = nextLevel(loud, 0, 1.5)
    expect(soon.place).toBeCloseTo(loud.place - 0.35)
    expect(soon.held).toBe(loud.place)
    const later = nextLevel(nextLevel(soon, 0, 2.3), 0, 2.5)
    expect(later.place).toBe(0)
    expect(later.held).toBeLessThan(loud.place)
  })

  it('remembers that it was too loud', () => {
    expect(nextLevel(nextLevel(SILENT, 1.2, 0), 0, 9).clipped).toBe(true)
    expect(nextLevel(SILENT, 0.99, 0).clipped).toBe(false)
  })
})
