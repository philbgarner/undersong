import { Checkbox, Text } from 'atomic-tui/react'
import { fitLength, type Grid } from '../../src/index.ts'
import { stemLabel, type BenchStem } from './bench.ts'
import { Dialog } from './frames.ts'
import { NumberField } from './NumberField.tsx'

const CLOSE = [{ id: 'close', label: 'Close' }]

interface LengthDialogProps {
  /** Whose loop it is. Undefined: closed. */
  stem: BenchStem | undefined
  grid: Grid
  /** Undefined: worked out from the length of the file. */
  onBars(bars: number | undefined): void
  onClose(): void
}

/** Where the loop of a file ends, and its tail begins. */
export function LengthDialog({ stem, grid, onBars, onClose }: LengthDialogProps) {
  const fit = stem && fitLength(grid, stem.duration, stem.bars)
  const about = !fit ? '' : fit.hasTail ? `The other ${fit.offBy.toFixed(2)} s are its tail. They are heard over the start of the loop, but only when it has just played.`
    : fit.offBy < -0.02 ? `The file ends ${(-fit.offBy).toFixed(2)} s before that.` : 'The file has nothing after that.'
  return (
    <Dialog open={stem !== undefined} title={stem ? `Loop length of ${stemLabel(stem)}` : 'Loop length'} dim={false} width={58} maxWidth={58} buttons={CLOSE} onSelect={onClose} onClose={onClose}>
      {stem && fit && (
        <>
          <Checkbox value={stem.bars === undefined} onChange={(auto) => onBars(auto ? undefined : fit.bars)}>work it out from the length of the file</Checkbox>
          <NumberField label="Bars" value={fit.bars} min={1} max={999} whole onChange={onBars} />
          <Text>{about}</Text>
        </>
      )}
      <Text>A tail that was mixed into the start of the file itself can't be taken out here. Save such a loop again without that.</Text>
    </Dialog>
  )
}
