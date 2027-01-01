// Colours that are worked out from a scheme, so that every scheme has them.
import { mixColor, rgb, unpackColor, type Color } from 'atomic-tui'

const isDark = (color: Color) => {
  const { r, g, b } = unpackColor(color)
  return r + g + b < 3 * 128
}

function hueOf(color: Color): number {
  const { r, g, b } = unpackColor(color)
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)]
  if (most === least) return 240
  const spread = most - least
  const sixth = most === r ? (g - b) / spread : most === g ? 2 + (b - r) / spread : 4 + (r - g) / spread
  return (sixth * 60 + 360) % 360
}

function fromHue(hue: number, saturation: number, lightness: number): Color {
  const part = (at: number) => {
    const k = (at + hue / 30) % 12
    return Math.round(255 * (lightness - saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return rgb(part(0), part(8), part(4))
}

/** Across the colour wheel from the background: yellow on blue. */
export const oppositeOf = (surface: Color): Color => (isDark(surface) ? fromHue(hueOf(surface) + 180, 1, 0.6) : fromHue(hueOf(surface) + 180, 0.95, 0.31))

/** The background of a frame in its middle and in its corners. */
export function vignetteOf(surface: Color, raised: Color): { middle: Color; corner: Color } {
  return isDark(surface)
    ? { middle: mixColor(surface, raised, 0.45), corner: mixColor(surface, '#000000', 0.5) }
    // Light needs a bigger difference to be seen. Past the colour of buttons, so that those still stand out at the edges.
    : { middle: mixColor(surface, '#ffffff', 0.6), corner: mixColor(raised, '#000000', 0.07) }
}

/** What to mix into a background for the rows of black and of white keys. */
export const keyShades = (surface: Color): Record<'black' | 'white', { color: Color; share: number }> =>
  isDark(surface)
    ? { black: { color: rgb(0, 0, 0), share: 0.5 }, white: { color: rgb(255, 255, 255), share: 0.14 } }
    : { black: { color: rgb(0, 0, 0), share: 0.18 }, white: { color: rgb(255, 255, 255), share: 0.55 } }

const LEVELS = 48
const ramps = new Map<string, Color[]>()

/** From the corner to the middle, in steps too small to see. */
export function vignetteRamp(surface: Color, raised: Color): readonly Color[] {
  const key = `${surface} ${raised}`
  let ramp = ramps.get(key)
  if (!ramp) {
    const { middle, corner } = vignetteOf(surface, raised)
    ramp = Array.from({ length: LEVELS }, (_, i) => mixColor(corner, middle, i / (LEVELS - 1)))
    ramps.set(key, ramp)
  }
  return ramp
}

/** How light a cell of a frame is, from 0 in a corner to 1 in the middle. */
export function vignetteAt(x: number, y: number, cols: number, rows: number): number {
  const across = (at: number, size: number) => {
    const share = (at + 0.5) / size
    return 4 * share * (1 - share)
  }
  return Math.sqrt(across(x, cols) * across(y, rows))
}
