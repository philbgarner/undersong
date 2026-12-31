import { describe, expect, it } from 'vitest'
import { unpackColor, type Color } from 'atomic-tui'
import { LOG_WARNING, MODES, SCHEMES } from './palettes.ts'
import { oppositeOf, vignetteOf } from './shades.ts'

const toHex = (color: Color) => {
  const { r, g, b } = unpackColor(color)
  return `#${[r, g, b].map((part) => part.toString(16).padStart(2, '0')).join('')}`
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const part = parseInt(hex.slice(at, at + 2), 16) / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** As in WCAG: from 1 to 21, and 4.5 is enough for text. */
function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number]
  return (high + 0.05) / (low + 0.05)
}

for (const mode of MODES) {
  it(`${mode} schemes have different ids`, () => {
    expect(new Set(SCHEMES[mode].map(({ id }) => id)).size).toBe(SCHEMES[mode].length)
  })
  describe.each(SCHEMES[mode])(`${mode}: $name`, ({ palette: p }) => {
    it('is what its mode says', () => {
      expect(luminance(p.surface) > 0.5).toBe(mode === 'light')
    })
    it('has a mark for the timeline that stands out', () => {
      expect(contrast(toHex(oppositeOf(p.surface)), p.surface)).toBeGreaterThanOrEqual(3)
    })
    it('can be read on every shade of a frame', () => {
      for (const shade of Object.values(vignetteOf(p.surface, p.surfaceRaised)).map(toHex)) {
        expect(contrast(p.text, shade)).toBeGreaterThanOrEqual(5.5)
        expect(contrast(p.textDim, shade)).toBeGreaterThanOrEqual(3.4)
        expect(contrast(p.title, shade)).toBeGreaterThanOrEqual(4)
      }
    })
    it.each([
      ['text', p.text, p.surface, 7],
      ['text on a field', p.text, p.surfaceRaised, 4.5],
      ['text on hover', p.text, p.hover, 4.5],
      ['dim text', p.textDim, p.surface, 4],
      ['title', p.title, p.surface, 4.5],
      ['accent', p.accent, p.surface, 4.5],
      ['menu letter', p.accent, p.surfaceRaised, 3.5],
      ['text on accent', p.accentText, p.accent, 4.5],
      ['level', p.good, p.surface, 4.5],
      ['log warning', LOG_WARNING, p.surface, 3.4],
    ])('%s can be read', (_, fg, bg, least) => {
      expect(contrast(fg, bg)).toBeGreaterThanOrEqual(least)
    })
  })
}

it('marks blue with yellow', () => {
  const { r, g, b } = unpackColor(oppositeOf('#081038'))
  expect(Math.min(r, g)).toBeGreaterThan(b + 100)
})
