import { Text, useGrid } from 'atomic-tui/react'
import type { Echo, Filters, Reverb } from '../../src/index.ts'
import { effectsOf, stemLabel, type BenchStem } from './bench.ts'
import { EffectControls } from './EffectControls.tsx'
import { Dialog } from './frames.ts'
import { sliderCols } from './ValueSlider.tsx'

const CLOSE = [{ id: 'close', label: 'Close' }]

interface EffectsDialogProps {
  /** Whose effects these are. Undefined: closed. */
  stem: BenchStem | undefined
  onEffects(change: Partial<{ echo: Echo; reverb: Reverb }>): void
  onCuts(cuts: Filters): void
  onShare(): void
  onClose(): void
}

export function EffectsDialog({ stem, onEffects, onCuts, onShare, onClose }: EffectsDialogProps) {
  const { cols } = useGrid()
  const width = Math.min(64, cols - 2)
  return (
    <Dialog open={stem !== undefined} title={stem ? `Effects of ${stemLabel(stem)}` : 'Effects'} dim={false} gap={0} width={width} maxWidth={64} buttons={CLOSE} onSelect={onClose} onClose={onClose}>
      {stem && (
        <EffectControls
          {...effectsOf(stem)} cuts={stem} width={sliderCols(width - 35)} wide={false} onEcho={(echo) => onEffects({ echo })} onReverb={(reverb) => onEffects({ reverb })}
          onCuts={onCuts} onShare={onShare}
        />
      )}
      <Text>For all stems: gives the others the same echo and room, but not how much of it.</Text>
    </Dialog>
  )
}
