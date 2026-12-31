// The frames of the studio: those of atomic-tui, with a background that gets darker towards the edges.
import {
  dialogControl, panel, toColor, windowControl, type CellPainter, type Color, type ControlDef,
} from 'atomic-tui'
import { controlComponent } from 'atomic-tui/react'
import { vignetteAt, vignetteRamp } from './shades.ts'

/** Shades the frame's own cells. What is in it is drawn later: text takes the shade, a button or a field has a colour of its own. */
function withVignette<P extends object, S, St extends { background: Color }>(def: ControlDef<P, S, St>): ControlDef<P, S, St> {
  const shade = (painter: CellPainter, cols: number, rows: number, background: Color, raised: Color) => {
    const plain = toColor(background)
    const ramp = vignetteRamp(background, raised)
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (painter.get(x, y)?.bg !== plain) continue
        painter.put(x, y, null, { bg: ramp[Math.round(vignetteAt(x, y, cols, rows) * (ramp.length - 1))] as Color })
      }
    }
  }
  return {
    ...def,
    paint(c, painter) {
      def.paint?.(c, painter)
      shade(painter, c.cols, c.rows, c.style.background, c.theme.colors.surfaceRaised)
    },
  }
}

export const Panel = controlComponent(withVignette(panel))
export const Window = controlComponent(withVignette(windowControl))
export const Dialog = controlComponent(withVignette(dialogControl))
