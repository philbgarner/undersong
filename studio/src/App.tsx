import { useCallback, useEffect, useMemo, useState } from 'react'
import type { CellPainter, ListItem } from 'atomic-tui'
import {
  Button, Column, Dialog, Draw, Dropdown, Label, Log, Panel, RadioGroup, Row, Scroll, Slider, Spacer, Text, TextArea, TextField, TuiRoot, useGrid, useShortcut, useTheme,
} from 'atomic-tui/react'
import { BPM_MAX, BPM_MIN, type Quantize } from '../../src/index.ts'
import { areaList, areasFor, MODE_FADE, type BenchStem, type Mode, type Plays } from './bench.ts'
import { FONT_SIZES, fontSizeFits, MIN_COLS, MIN_ROWS, ROOMY_COLS, ROOMY_ROWS, useFontSize, type FontSize } from './fontSize.ts'
import { MenuBar, type BarMenu } from './MenuBar.tsx'
import { Tour, TOUR_STEPS } from './Tour.tsx'
import { ThemesDialog } from './ThemesDialog.tsx'
import { useColours, type Colours } from './themes.ts'
import { useTour } from './useTour.ts'
import { METER_STEPS, START_VOLUME, useBench, useLive, type Live, type LiveStem } from './useBench.ts'

const playsItems = (areas: number): ListItem[] => [
  { id: 'always', label: 'always' },
  { id: 'never', label: 'never' },
  ...areaList(areas).map((area) => ({ id: area, label: `in area ${area}` })),
]
/** The most rows of area buttons shown at once, where the panel doesn't scroll as a whole. */
const AREA_ROWS = 3
const REPLACE = [
  { id: 'keep', label: 'Keep this one' },
  { id: 'go', label: 'Lose them' },
]
const CREDITS_HINT = 'Music by ...'
const CLOSE = [{ id: 'close', label: 'Close' }]
const ABOUT = `undersong studio

Adaptive music for web games. MIT licence.

Font: IBM VGA 9x16 from the Ultimate Oldschool PC Font Pack by VileR (int10h.org), CC BY-SA 4.0.`
const MODES: ListItem[] = [
  { id: 'layers', label: 'adds a layer' },
  { id: 'loops', label: 'switches the loop' },
]
const TIMINGS: ListItem[] = [
  { id: 'now', label: 'at once' },
  { id: 'beat', label: 'next beat' },
  { id: 'bar', label: 'next bar' },
  { id: 'loop', label: 'next loop' },
]
const percent = (value: number) => `${Math.round(value * 100)}%`
const seconds = (value: number) => `${value.toFixed(2)} s`

interface NumberFieldProps {
  label: string
  value: number
  min: number
  max: number
  whole?: boolean
  disabled?: boolean
  onChange(value: number): void
}

/** A field that passes on only numbers that fit, and shows what was typed until then. */
function NumberField({ label, value, min, max, whole = false, disabled = false, onChange }: NumberFieldProps) {
  const [text, setText] = useState(String(value))
  const [shown, setShown] = useState(value)
  if (shown !== value) {
    setShown(value)
    setText(String(value))
  }
  const edit = (next: string) => {
    setText(next)
    const number = Number(next)
    if (next.trim() === '' || !(number >= min && number <= max) || (whole && !Number.isInteger(number))) return
    setShown(number)
    onChange(number)
  }
  return (
    <Row gap={1}>
      <Label>{label}</Label>
      <TextField disabled={disabled} width={6} maxLength={6} value={text} onChange={edit} onSubmit={() => setText(String(value))} />
    </Row>
  )
}

/** The beats of this bar, and where the loop is. */
function Beats({ live, beatsPerBar, bars }: { live: Live; beatsPerBar: number; bars: number }) {
  const { colors } = useTheme()
  const { playing, bar, beat } = live
  const draw = useCallback(
    (painter: CellPainter) => {
      const count = playing ? `bar ${bar + 1}/${bars}  beat ${beat + 1}/${beatsPerBar}` : 'stopped'
      painter.text(0, 0, count, { fg: playing ? colors.textStrong : colors.textDim })
      for (let i = 0; i < beatsPerBar; i++) {
        const on = playing && i === beat
        painter.fill(26 + i * 4, 0, 3, 1, '█', { fg: on ? (i === 0 ? colors.accent : colors.good) : colors.hover })
      }
      const across = Math.min(painter.cols, Math.max(bars, 64))
      for (let x = 0; x < across; x++) {
        const at = Math.floor((x * bars) / across)
        const fg = playing && at === bar ? colors.accent : at % 2 ? colors.hover : colors.pressed
        painter.put(x, 1, '▄', { fg })
      }
    },
    [playing, bar, beat, beatsPerBar, bars, colors],
  )
  return <Draw width="fill" height={2} draw={draw} />
}

function Meter({ level }: { level: number }) {
  const { colors } = useTheme()
  const draw = useCallback(
    (painter: CellPainter) => {
      const cells = Math.round((Math.min(level, METER_STEPS) / METER_STEPS) * painter.cols)
      painter.fill(0, 0, painter.cols, 1, '■', { fg: colors.hover })
      painter.fill(0, 0, cells, 1, '■', { fg: colors.good })
    },
    [level, colors],
  )
  return <Draw width={10} height={1} draw={draw} />
}

function status(live: LiveStem | undefined, playing: boolean): string {
  if (!live || !playing) return ''
  if (live.wait !== null) return `${live.target > 0 ? 'starts' : 'stops'} in ${live.wait} ${live.wait === 1 ? 'beat' : 'beats'}`
  return live.level === 0 && live.target === 0 ? 'silent' : live.level === Math.round(live.target * METER_STEPS) ? 'playing' : 'fading'
}

interface StemRowProps {
  stem: BenchStem
  places: ListItem[]
  live: LiveStem | undefined
  playing: boolean
  roomy: boolean
  onChange(part: Partial<BenchStem>): void
  onRemove(): void
}

/** One row, or two where there is no room for that. */
function StemRow({ stem, places, live, playing, roomy, onChange, onRemove }: StemRowProps) {
  const plays = <Dropdown width={13} items={places} value={stem.plays} onChange={(id) => onChange({ plays: id as Plays })} />
  const volume = (
    <Slider width={24} min={0} max={1} step={0.05} value={stem.volume} format={percent} onChange={(next) => onChange({ volume: next })} />
  )
  const meter = <Meter level={playing ? (live?.level ?? 0) : 0} />
  const state = <Label width={18}>{status(live, playing)}</Label>
  const remove = <Button onClick={onRemove}> x </Button>
  if (roomy) {
    return (
      <Row gap={2}>
        <Label width={20}>{stem.name}</Label>
        {plays}
        {volume}
        {meter}
        {state}
        {remove}
      </Row>
    )
  }
  return (
    <Column>
      <Row gap={2}>
        <Label width={24}>{stem.name}</Label>
        {plays}
        <Label width={10}> </Label>
        {remove}
      </Row>
      <Row gap={2}>
        {volume}
        {meter}
        {state}
      </Row>
    </Column>
  )
}

interface StudioProps {
  colours: Colours
  fontSize: FontSize
  onFontSize(size: FontSize): void
}

function Studio({ colours, fontSize, onFontSize }: StudioProps) {
  const { cols, rows } = useGrid()
  const roomy = cols >= ROOMY_COLS && rows >= ROOMY_ROWS
  const { colors } = useTheme()
  const insideStyle = useMemo(
    () => ({ background: colors.accent, text: colors.accentText, hoverBg: colors.accent, pressedBg: colors.accent }),
    [colors],
  )
  const bench = useBench()
  const { name, mode, bpm, beatsPerBar, bars, quantize, fade, areas, stems } = bench.bench
  const places = useMemo(() => playsItems(areas), [areas])
  const live = useLive(bpm)
  const tour = useTour(TOUR_STEPS)
  const [volume, setVolume] = useState(START_VOLUME)
  const [about, setAbout] = useState(false)
  const [themes, setThemes] = useState(false)
  const [credits, setCredits] = useState(false)
  const { loading } = bench
  const empty = stems.length === 0

  const menus: BarMenu[] = [
    {
      title: 'File',
      items: [
        { id: 'new', label: 'New', disabled: loading },
        { id: 'open', label: 'Open...', hint: 'Ctrl+O', disabled: loading },
        { id: 'save', label: 'Save', hint: 'Ctrl+S', disabled: loading || empty },
        { id: 'export', label: 'Export settings', disabled: loading || empty },
        { id: 'line', separator: true },
        { id: 'add', label: 'Add audio files...', disabled: loading },
        { id: 'demo', label: 'Add demo tones', disabled: loading },
      ],
    },
    {
      title: 'Music',
      items: [
        { id: 'play', label: live.playing ? 'Stop' : 'Play', hint: 'P', disabled: empty },
        { id: 'reset', label: 'Leave every area' },
      ],
    },
    {
      title: 'Settings',
      items: [
        { id: 'light', label: 'Light mode', glyph: colours.mode === 'light' ? '✓' : ' ' },
        { id: 'themes', label: 'Themes...' },
        { id: 'line', separator: true },
        ...FONT_SIZES.map((size) => ({
          id: `size-${size}`,
          label: `Font size ${size}`,
          glyph: size === fontSize ? '✓' : ' ',
          ...(fontSizeFits(size) ? {} : { disabled: true, hint: 'window too small' }),
        })),
        { id: 'line-2', separator: true },
        { id: 'tour-start', label: 'Show the tour at the start', glyph: tour.hidden ? ' ' : '✓' },
      ],
    },
    {
      title: 'Help',
      items: [
        { id: 'tour', label: 'Take the tour' },
        { id: 'line', separator: true },
        { id: 'about', label: 'About' },
      ],
    },
  ]
  const commands: Record<string, () => void> = {
    new: bench.newProject,
    open: bench.openProject,
    save: bench.save,
    export: bench.exportSettings,
    add: bench.pickFiles,
    demo: bench.addDemo,
    play: live.playing ? bench.stop : bench.play,
    reset: bench.reset,
    tour: tour.start,
    light: () => colours.setMode(colours.mode === 'light' ? 'dark' : 'light'),
    themes: () => setThemes(true),
    ...Object.fromEntries(FONT_SIZES.map((size) => [`size-${size}`, () => onFontSize(size)])),
    'tour-start': () => tour.setHidden(!tour.hidden),
    about: () => setAbout(true),
  }
  const run = (id: string) => commands[id]?.()
  useShortcut('Ctrl+O', bench.openProject, { enabled: !loading })
  // Also when there is nothing to save, or the browser would save the page.
  useShortcut('Ctrl+S', () => {
    if (!loading && !empty) bench.save()
  })

  const volumeSlider = (
    <Row gap={2}>
      <Label>Volume</Label>
      <Slider
        width={22} min={0} max={1} step={0.05} value={volume} format={percent}
        onChange={(next) => {
          setVolume(next)
          bench.setVolume(next)
        }}
      />
    </Row>
  )
  const stemRows = (
    <>
      {empty && (
        <Text>{loading ? 'Loading...' : 'Drop audio files or a saved project here, or use the File menu. Nothing is uploaded.'}</Text>
      )}
      {stems.map((stem) => (
        <StemRow
          key={stem.id}
          stem={stem}
          places={places}
          live={live.stems[stem.id]}
          playing={live.playing}
          roomy={roomy}
          onChange={(part) => bench.changeStem(stem.id, part)}
          onRemove={() => bench.removeStem(stem.id)}
        />
      ))}
    </>
  )
  const area = roomy ? 'area ' : ''
  // As many side by side as fit: a button is at most " Leave area " and the number, and there is a gap after each.
  const buttonWidth = ` Leave ${area}${areas} `.length + (roomy ? 2 : 1)
  const perRow = Math.max(1, Math.floor((cols - 6) / buttonWidth))
  const areaRows = Array.from({ length: Math.ceil(areas / perRow) }, (_, i) => areaList(areas).slice(i * perRow, (i + 1) * perRow))
  const areaButtons = areaRows.map((row) => (
    <Row key={row[0]} gap={roomy ? 2 : 1}>
      {row.map((one) => (
        <Button key={one} {...(one.length === 1 ? { shortcut: one } : {})} style={bench.inside.has(one) ? insideStyle : undefined} onClick={() => bench.toggleArea(one)}>
          {bench.inside.has(one) ? ` Leave ${area}${one} ` : ` Enter ${area}${one} `}
        </Button>
      ))}
    </Row>
  ))
  const panels = (
    <>
      <Panel title="undersong studio">
        <Row gap={2}>
          <Button shortcut="p" disabled={empty} onClick={live.playing ? bench.stop : bench.play}>
            {live.playing ? ' ■ Stop (P) ' : ' ► Play (P) '}
          </Button>
          <Label>{roomy ? 'Project name' : 'Name'}</Label>
          <TextField width={roomy ? 24 : 18} maxLength={60} value={name} onChange={(next) => bench.change({ name: next })} />
          <Button onClick={() => setCredits(true)}> Credits... </Button>
          <Spacer />
          {roomy && volumeSlider}
        </Row>
        {!roomy && volumeSlider}
      </Panel>
      <Panel title="Time">
        <Row gap={roomy ? 3 : 1}>
          <NumberField label="BPM" value={bpm} min={BPM_MIN} max={BPM_MAX} onChange={(next) => bench.change({ bpm: next })} />
          <NumberField label="Beats per bar" value={beatsPerBar} min={1} max={16} whole onChange={(next) => bench.change({ beatsPerBar: next })} />
          <NumberField
            label={roomy ? 'Loop length in bars' : 'Loop in bars'} value={bars} min={1} max={999} whole disabled={mode === 'loops'}
            onChange={(next) => bench.change({ bars: next })}
          />
        </Row>
        <Beats live={live} beatsPerBar={beatsPerBar} bars={live.playing ? live.bars : bars} />
      </Panel>
      {roomy ? (
        <Panel title="Stems" height="fill" minHeight={6}>
          <Scroll>{stemRows}</Scroll>
        </Panel>
      ) : (
        <Panel title="Stems">{stemRows}</Panel>
      )}
      <Panel title="Triggers" gap={roomy ? 1 : 0}>
        {roomy && areaRows.length > AREA_ROWS ? <Scroll height={AREA_ROWS}>{areaButtons}</Scroll> : <Column>{areaButtons}</Column>}
        <Row gap={roomy ? 2 : 1}>
          <Button onClick={bench.addArea}> + Area </Button>
          <Button disabled={areas < 2 || areasFor(stems, 0) === areas} onClick={bench.removeArea}>{` - Area ${areas} `}</Button>
          <Button onClick={bench.reset}> Leave all </Button>
        </Row>
        <Row gap={2}>
          <Label>An area</Label>
          <RadioGroup
            direction="row" items={MODES} value={mode}
            onChange={(id) => bench.change({ mode: id as Mode, fade: MODE_FADE[id as Mode] })}
          />
        </Row>
        <Row gap={2}>
          <Label>Change on the</Label>
          <Dropdown width={13} items={TIMINGS} value={quantize} onChange={(id) => bench.change({ quantize: id as Quantize })} />
          <Label>Fade</Label>
          <Slider
            width={roomy ? 30 : 20} min={0} max={4} step={0.01} value={fade} format={seconds}
            onChange={(next) => bench.change({ fade: next })}
          />
        </Row>
      </Panel>
      <Panel title="What happened" height={9}>
        <Log log={bench.log} />
      </Panel>
    </>
  )

  return (
    <Column width="fill" height="fill" align="stretch">
      <MenuBar menus={menus} onSelect={run} status={`${name || 'No name'}${bench.unsaved ? ' (not saved)' : ''}`} />
      {roomy ? panels : <Scroll><Column width="fill" align="stretch">{panels}</Column></Scroll>}
      <Tour tour={tour} />
      <Dialog
        open={bench.waiting !== null}
        title="Unsaved changes"
        message="This project has changes that are not saved. They will be lost."
        buttons={REPLACE}
        onSelect={(id) => (id === 'go' ? bench.replace() : bench.forgetWaiting())}
        onClose={bench.forgetWaiting}
      />
      <Dialog
        open={credits} title="Credits" width={Math.min(66, cols - 2)} maxWidth={66} buttons={CLOSE}
        onSelect={() => setCredits(false)} onClose={() => setCredits(false)}
      >
        <Text>Who made the music, how it may be used, and where to find them. It is saved in the project as CREDITS.txt.</Text>
        <TextArea
          width="fill" height={Math.min(12, rows - 9)} maxLength={20_000} placeholder={CREDITS_HINT}
          value={bench.bench.credits} onChange={(next) => bench.change({ credits: next })}
        />
      </Dialog>
      <ThemesDialog open={themes} onClose={() => setThemes(false)} colours={colours} />
      <Dialog
        open={about} title="About" message={ABOUT} buttons={CLOSE}
        onSelect={() => setAbout(false)} onClose={() => setAbout(false)}
      />
    </Column>
  )
}

export function App() {
  const colours = useColours()
  const [fontSize, setFontSize] = useFontSize()
  // For what the text grid leaves free at the edges.
  const page = colours.chosen[colours.mode].palette.surface
  useEffect(() => document.documentElement.style.setProperty('--page', page), [page])
  return (
    <TuiRoot theme={colours.theme} scale={Number(fontSize)} minCols={MIN_COLS} minRows={MIN_ROWS}>
      <Studio colours={colours} fontSize={fontSize} onFontSize={setFontSize} />
    </TuiRoot>
  )
}
