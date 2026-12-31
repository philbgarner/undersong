import { Text, useGrid } from 'atomic-tui/react'
import type { Echo, Filters, Reverb } from '../../src/index.ts'
import { effectsOf, stemLabel, type BenchStem } from './bench.ts'
import { EffectControls } from './EffectControls.tsx'
import { Dialog } from './frames.ts'

const CLOSE = [{ id: 'close', label: 'Close' }]
/** Room for reverb in one row, and echo and filter in the other. */
const WIDTH = 72

interface EffectsDialogProps {
  /** Whose effects these are. Undefined: closed. */
  stem: BenchStem | undefined
  onEffects(change: Partial<{ echo: Echo; reverb: Reverb }>): void
  onCuts(cuts: Filters): void
  onShare(): void
  onClose(): void
}

export function EffectsDialog({ stem, onEffects, onCuts, onShare, onClose }: EffectsDialogProps) {
  const { cols, rows } = useGrid()
  const width = Math.min(WIDTH, cols - 2)
  return (
    <Dialog open={stem !== undefined} title={stem ? `Effects of ${stemLabel(stem)}` : 'Effects'} dim={false} gap={0} width={width} maxWidth={WIDTH} buttons={CLOSE} onSelect={onClose} onClose={onClose}>
      {stem && (
        <EffectControls
          {...effectsOf(stem)} cuts={stem} room={width - 4} rows={rows - 8} onEcho={(echo) => onEffects({ echo })} onReverb={(reverb) => onEffects({ reverb })}
          onCuts={onCuts} onShare={onShare}
        />
      )}
      <Text>For all stems: gives the others the same echo and room, but not how much of it.</Text>
    </Dialog>
  )
}
