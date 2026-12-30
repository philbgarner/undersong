import { useState } from 'react'
import { chooseScale } from 'atomic-tui'
import { useStored } from './useStored.ts'

export const FONT_SIZES = ['1', '2', '3'] as const
export type FontSize = (typeof FONT_SIZES)[number]

/** The smallest grid the studio works in. Below that the library makes the text smaller by itself. */
export const MIN_COLS = 64
export const MIN_ROWS = 18
/** From here on everything is shown side by side, without scrolling. */
export const ROOMY_COLS = 100
export const ROOMY_ROWS = 36

const fits = (scale: number, minCols: number, minRows: number) => {
  const dpr = window.devicePixelRatio
  return chooseScale({ scale, minCols, minRows, dpr, deviceWidth: innerWidth * dpr, deviceHeight: innerHeight * dpr }) === scale
}

/** Whether the window has room for a size. */
export const fontSizeFits = (size: FontSize) => fits(Number(size), MIN_COLS, MIN_ROWS)

/** The size of the text. Remembered; at first it is the largest of 1 and 2 at which everything can be seen. */
export function useFontSize() {
  const [first] = useState<FontSize>(() => (fits(2, ROOMY_COLS, ROOMY_ROWS) ? '2' : '1'))
  return useStored('font-size', FONT_SIZES, first)
}
