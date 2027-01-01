import { useState } from 'react'
import { Label, Row, Text, useGrid } from 'atomic-tui/react'
import type { Echo, Filters, Reverb } from '../../src/index.ts'
import { setDrumSend, type Pattern } from '../../src/synth/index.ts'
import { Fader } from './Turnable.tsx'
import { percent } from './sound.ts'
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
  /** The amounts of a drum are in its pattern. */
  onPattern(pattern: Pattern): void
  onCuts(cuts: Filters): void
  onShare(): void
  /** Left out where the list has it already. */
  onVolume?: ((volume: number) => void) | undefined
  onClose(): void
}

export function EffectsDialog({ stem, onEffects, onPattern, onCuts, onShare, onVolume, onClose }: EffectsDialogProps) {
  const { cols, rows } = useGrid()
  const [picked, setPicked] = useState({ id: '', drum: 0 })
  const drum = picked.id === stem?.id ? picked.drum : 0
  const setDrum = (next: number) => stem && setPicked({ id: stem.id, drum: next })
  const width = Math.min(WIDTH, cols - 2)
  return (
    <Dialog open={stem !== undefined} title={stem ? `Effects of ${stemLabel(stem)}` : 'Effects'} dim={false} gap={0} width={width} maxWidth={WIDTH} buttons={CLOSE} onSelect={onClose} onClose={onClose}>
      {stem && onVolume && (
        <Row gap={2}>
          <Label>Volume when it plays outside arrangements</Label>
          <Fader name="Volume outside arrangements" width={19} valueWidth={4} min={0} max={1} step={0.01} value={stem.volume} format={percent} start={1} onChange={onVolume} />
        </Row>
      )}
      {stem && (
        <EffectControls
          {...effectsOf(stem)} cuts={stem} room={width - 4} rows={rows - (onVolume ? 9 : 8)} onEcho={(echo) => onEffects({ echo })} onReverb={(reverb) => onEffects({ reverb })}
          onCuts={onCuts} onShare={onShare}
          kit={stem.pattern?.drums && {
            pattern: stem.pattern, drum, onDrum: setDrum,
            onSend: (kind, amount) => stem.pattern && onPattern(setDrumSend(stem.pattern, drum, { [kind]: amount })),
          }}
        />
      )}
      <Text>For all stems: gives the others the same echo and room, but not how much of it.</Text>
    </Dialog>
  )
}
