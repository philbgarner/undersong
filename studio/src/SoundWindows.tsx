// What the Synth, Effects and Keyboard windows show about the stem that is selected. The editors of notes have their own.
import { useState } from 'react'
import { Button, Dropdown, Label, Row, Spacer, Text } from 'atomic-tui/react'
import { FILTER_HERTZ, type Filters } from '../../src/index.ts'
import { changeInstrument, pitchName, PRESETS, resetEffects, resetInstrument, setDrumSend, type Instrument, type Pattern } from '../../src/synth/index.ts'
import { effectsOf, withEffects, type BenchStem } from './bench.ts'
import { EffectControls } from './EffectControls.tsx'
import { Piano, usePiano } from './Piano.tsx'
import { keyPitch } from './pianoKeys.ts'
import { percent, presetInstrument } from './sound.ts'
import { SynthPanel, synthRows } from './SynthPanel.tsx'
import { Fader, KNOB_ROWS } from './Turnable.tsx'

interface Inside { cols: number; rows: number }
type Change = (part: Partial<BenchStem>) => void

/** Which drum of a kit it is about. It is forgotten when another stem is selected. */
function useDrum(stem: BenchStem): [number, (drum: number) => void] {
  const [picked, setPicked] = useState({ id: stem.id, drum: 0 })
  const count = stem.pattern?.drums?.length ?? 0
  return [picked.id === stem.id && picked.drum < count ? picked.drum : 0, (drum) => setPicked({ id: stem.id, drum })]
}

function DrumPicker({ pattern, drum, onDrum }: { pattern: Pattern; drum: number; onDrum(drum: number): void }) {
  return pattern.drums && <Dropdown width={15} items={pattern.drums.map(({ name }, i) => ({ id: `${i}`, label: name }))} value={`${drum}`} onChange={(id) => onDrum(Number(id))} />
}

export function SynthWindow({ stem, cols, rows, onChange }: Inside & { stem: BenchStem | undefined; onChange: Change }) {
  if (!stem) return <Text>Select a stem first.</Text>
  if (!stem.pattern) return <Text>{stem.arrangement ? 'An arrangement has no synth of its own. Select one of its loops.' : 'A recording has no synth. Select a loop that was made here.'}</Text>
  return <PatternSynth stem={stem} pattern={stem.pattern} cols={cols} rows={rows} onChange={onChange} />
}

function PatternSynth({ stem, pattern, cols, rows, onChange }: Inside & { stem: BenchStem; pattern: Pattern; onChange: Change }) {
  const [drum, setDrum] = useDrum(stem)
  const instrument = pattern.drums?.[drum]?.instrument ?? pattern.instrument
  const plain = resetInstrument(pattern, pattern.drums ? drum : undefined)
  return (
    <>
      <Row gap={1}>
        <DrumPicker pattern={pattern} drum={drum} onDrum={setDrum} />
        <Spacer />
        <Button disabled={plain === pattern} onClick={() => onChange({ pattern: plain })}>Reset to default</Button>
      </Row>
      {instrument && (
        <SynthPanel
          instrument={instrument} preset={presetInstrument(pattern, drum)} room={cols} rows={rows - 1} knobRows={synthRows(cols, KNOB_ROWS.big) < rows ? KNOB_ROWS.big : KNOB_ROWS.small}
          onChange={(part) => onChange({ pattern: changeInstrument(pattern, part, drum) })}
        />
      )}
    </>
  )
}

interface EffectsWindowProps extends Inside {
  stem: BenchStem | undefined
  bpm: number
  onChange: Change
  onShare(): void
  /** It also plays outside of arrangements, where the list has its volume in those. */
  hasOwnVolume: boolean
}

export function EffectsWindow({ stem, ...props }: EffectsWindowProps) {
  return stem ? <StemEffects {...props} stem={stem} /> : <Text>Select a stem first.</Text>
}

function StemEffects({ stem, bpm, cols, rows, onChange, onShare, hasOwnVolume }: EffectsWindowProps & { stem: BenchStem }) {
  const [drum, setDrum] = useDrum(stem)
  const { pattern } = stem
  const reset = () => onChange({ ...(pattern ? { pattern: resetEffects(pattern) } : {}), lowCut: FILTER_HERTZ.min, highCut: FILTER_HERTZ.max })
  return (
    <>
      {hasOwnVolume && (
        <Row gap={2}>
          <Label>Volume when it plays outside arrangements</Label>
          <Fader name="Volume outside arrangements" width={19} valueWidth={4} min={0} max={1} step={0.01} value={stem.volume} format={percent} start={1} onChange={(volume) => onChange({ volume })} />
        </Row>
      )}
      <EffectControls
        bpm={bpm} {...effectsOf(stem)} cuts={stem} room={cols} rows={rows - (hasOwnVolume ? 2 : 1)}
        onEcho={(echo) => onChange(withEffects(stem, { echo }))} onReverb={(reverb) => onChange(withEffects(stem, { reverb }))}
        onCuts={(cuts: Filters) => onChange(cuts)} onShare={onShare}
        kit={pattern?.drums && { pattern, drum, onDrum: setDrum, onSend: (kind, amount) => onChange({ pattern: setDrumSend(pattern, drum, { [kind]: amount }) }) }}
      />
      <Row gap={1}>
        <Label>{cols >= 76 ? 'For all stems: gives the others the same echo and room.' : ''}</Label>
        <Spacer />
        {pattern && <Button onClick={reset}>Reset to default</Button>}
      </Row>
    </>
  )
}

export function KeyboardWindow({ stem, rows, onHold }: Inside & { stem: BenchStem | undefined; onHold(instrument: Instrument, pitch: number): () => void }) {
  if (!stem?.pattern) return <Text>Select a loop that was made here, to play its sound.</Text>
  return <PatternPiano key={stem.id} pattern={stem.pattern} rows={rows} onHold={onHold} />
}

function PatternPiano({ pattern, rows, onHold }: { pattern: Pattern; rows: number; onHold(instrument: Instrument, pitch: number): () => void }) {
  const { drums } = pattern
  const count = drums?.length ?? null
  const piano = usePiano({
    drums: count, low: PRESETS.find(({ id }) => id === pattern.preset)?.low ?? 60,
    onHold: (pitch) => {
      const sound = drums?.[pitch]?.instrument ?? pattern.instrument
      return sound ? onHold(sound, drums?.[pitch]?.pitch ?? pitch) : () => {}
    },
  })
  return (
    <>
      <Piano
        piano={piano} rows={rows - 1} isKit={Boolean(drums)}
        nameOf={(key) => {
          const pitch = keyPitch(key, piano.start, count)
          return pitch === null ? null : (drums?.[pitch]?.name ?? pitchName(pitch))
        }}
      />
      <Label>{drums ? 'Each key is a drum.' : 'Z and X go an octave down and up.'}</Label>
    </>
  )
}
