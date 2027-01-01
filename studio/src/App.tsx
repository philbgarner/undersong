import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CellPainter, ListItem, UiNode } from 'atomic-tui'
import {
  Button, Column, Draw, Dropdown, Label, Log, Menu, RadioGroup, Row, Scroll, Spacer, Text, TextArea, TextField, TuiRoot, useGrid, useShortcut, useTheme,
} from 'atomic-tui/react'
import { BPM_MAX, BPM_MIN, guessGrids, type Quantize } from '../../src/index.ts'
import { PRESETS, removeTrack, setTrackVolume } from '../../src/synth/index.ts'
import { Dialog, LitRow, Panel } from './frames.ts'
import { AboutDialog, useAbout } from './AboutDialog.tsx'
import { AudioEditor } from './AudioEditor.tsx'
import { ArrangementEditor } from './ArrangementEditor.tsx'
import { EffectsDialog } from './EffectsDialog.tsx'
import { NumberField } from './NumberField.tsx'
import { OnOver } from './Overlay.tsx'
import { MetalDefs } from './hardware.tsx'
import { LengthDialog } from './LengthDialog.tsx'
import { LoopEditor } from './LoopEditor.tsx'
import { areaList, areasFor, MODE_FADE, arrangementsWith, assetOf, cutsFrom, doubled, hasEffects, isCut, isInArea, isMade, playsLabel, stemLabel, stemSource, stemTree, withEffects, type Bench, type BenchStem, type Mode, type Plays } from './bench.ts'
import { FONT_SIZES, fontSizeFits, MIN_COLS, MIN_ROWS, ROOMY_COLS, ROOMY_ROWS, useFontSize, type FontSize } from './fontSize.ts'
import { usePlayKeys } from './keys.ts'
import { MenuBar, type BarMenu } from './MenuBar.tsx'
import { savingOf, type Saving } from './SaveButton.tsx'
import { Tour, TOUR_STEPS } from './Tour.tsx'
import { Fader } from './Turnable.tsx'
import { ThemesDialog } from './ThemesDialog.tsx'
import { useColours, type Colours } from './themes.ts'
import { useStored } from './useStored.ts'
import { useTour } from './useTour.ts'
import { LOOP_VOLUME, METER_STEPS, START_VOLUME, useBench, useLive, type Live, type LiveStem } from './useBench.ts'

const playsItems = (areas: number): ListItem[] => [
  ...(['always', 'never', 'arrangement'] as const),
  ...areaList(areas),
  ...areaList(areas).map((area) => `not-${area}` as const),
].map((plays) => ({ id: plays, label: playsLabel(plays) }))
/** The most rows of area buttons shown at once, where the panel doesn't scroll as a whole. */
const AREA_ROWS = 3
const REPLACE = [
  { id: 'keep', label: 'Keep this one' },
  { id: 'go', label: 'Lose them' },
]
const REMOVE = [
  { id: 'out', label: 'Take it out of there' },
  { id: 'go', label: 'Remove it everywhere' },
  { id: 'keep', label: 'Cancel' },
]
const CREDITS_HINT = 'Music by ...'
const CLOSE = [{ id: 'close', label: 'Close' }]
const TIMING_HELP = `BPM: how fast the music is, in beats per minute. Tap your foot to it and count for a minute.

Beats per bar: how many beats until it feels like starting over. Nearly always 4; a waltz has 3.

Loop length in bars: how long the music goes on before it repeats. Often 4, 8 or 16.

Files from one song usually share all of these. If you don't know the BPM, Find BPM suggests some from how long they are.`
/** The preset whose shape and effects a sound of one's own gets at first. */
const OWN_BASE = 'pluck'
/** The most tempos to choose from. */
const GUESSES = 5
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
const watchFull = (changed: () => void) => {
  document.addEventListener('fullscreenchange', changed)
  return () => document.removeEventListener('fullscreenchange', changed)
}
const percent = (value: number) => `${Math.round(value * 100)}%`
const seconds = (value: number) => `${value.toFixed(2)} s`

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
  if (live.resting && live.target > 0) return 'rests in this bar'
  return live.level === 0 && live.target === 0 ? 'silent' : live.level === Math.round(live.target * METER_STEPS) ? 'playing' : 'fading'
}

/** What a stem does in one arrangement. The engine has it only for all of them together. */
function liveIn(live: Live, bench: Pick<Bench, 'stems'>, id: string, parent: string): LiveStem | undefined {
  const isOn = (one: string) => {
    const now = live.stems[one]
    return now !== undefined && (now.level > 0 || now.target > 0 || now.wait !== null)
  }
  const isElsewhere = !isOn(parent) && arrangementsWith(bench, id).some((other) => isOn(other.id))
  return isElsewhere ? { level: 0, target: 0, resting: false, wait: null } : live.stems[id]
}

interface StemRowProps {
  stem: BenchStem
  /** The arrangement that it is listed in, with its volume there. */
  within?: { volume: number; isLast: boolean; onVolume(volume: number): void } | undefined
  /** Of an arrangement with stems in it: whether they are shown. */
  fold?: { isOpen: boolean; onToggle(): void } | undefined
  places: ListItem[]
  live: LiveStem | undefined
  playing: boolean
  roomy: boolean
  /** Where it takes two rows: there is room for whole names. */
  wide: boolean
  loading: boolean
  onChange(part: Partial<BenchStem>): void
  onCopy(): void
  onRemove(): void
  onEdit(): void
  onEffects(): void
  saving: Saving
}

/** From here on there is room for a stem and its instrument in one row. */
const ONE_ROW_COLS = 135

/** One row, or two where there is no room for that. */
function StemRow({ stem, within, fold, places, live, playing, roomy, wide, loading, onChange, onCopy, onRemove, onEdit, onEffects, saving }: StemRowProps) {
  const [menu, setMenu] = useState(false)
  const opener = useRef<UiNode>(null)
  const items = useMemo<ListItem[]>(
    () => [
      { id: 'edit', label: stem.pattern ? 'Notes...' : stem.arrangement ? 'Arrangement...' : isCut(stem) ? 'Loop in the audio...' : 'Create loop from audio...' },
      { id: 'effects', label: 'Effects...', glyph: hasEffects(stem) ? '✓' : ' ' },
      ...(isMade(stem) ? [{ id: 'line', separator: true }, ...saving.items] : []),
    ],
    [stem, saving],
  )
  const [isOver, setOver] = useState(false)
  const { colors } = useTheme()
  const dim = useMemo(() => ({ text: colors.textDim }), [colors])
  const source = stemSource(stem)
  const name = (width: number) => (
    <TextField width={width} maxLength={60} placeholder={source} value={stem.name} onChange={(next) => onChange({ name: next })} />
  )
  // A file that still goes by its own name needn't be named twice.
  const plain = !isMade(stem) && source === stem.name
  const instrument = (width: number) => <Label width={width} style={dim}>{plain ? '' : source}</Label>
  const actions: Record<string, () => void> = { edit: onEdit, effects: onEffects }
  const lead = fold
    ? <Button width={3} onClick={fold.onToggle}>{fold.isOpen ? '▼' : '►'}</Button>
    : <Label width={3} style={dim}>{within ? (within.isLast ? ' └─' : ' ├─') : ''}</Label>
  const plays = <Dropdown width={17} items={places} value={stem.plays} onChange={(id) => onChange({ plays: id as Plays })} />
  const volume = (
    <Fader
      name={`Volume of ${stemLabel(stem)}`} width={roomy ? 13 : 19} valueWidth={4} min={0} max={1} step={0.01} value={within?.volume ?? stem.volume} format={percent}
      start={within ? stem.volume : stem.pattern ? LOOP_VOLUME : 1} onChange={within?.onVolume ?? ((next) => onChange({ volume: next }))}
    />
  )
  const meter = <Meter level={playing ? (live?.level ?? 0) : 0} />
  const state = <Label width={18}>{stem.plays === 'arrangement' && !within ? 'in no arrangement' : status(live, playing)}</Label>
  const edit = (
    <>
      <Button ref={opener} onClick={() => setMenu(true)}>Edit</Button>
      <Menu open={menu} anchor={opener} items={items} onSelect={(id) => (actions[id] ?? (() => saving.onSelect(id)))()} onClose={() => setMenu(false)} />
    </>
  )
  const copy = <Button disabled={loading} onClick={onCopy}>Dupl</Button>
  const remove = <Button onClick={onRemove}>x</Button>
  if (roomy) {
    return (
      <OnOver value={setOver}>
        <LitRow width="fill" gap={1} isLit={isOver}>
          {lead}
          {name(20)}
          {instrument(14)}
          {plays}
          {volume}
          {meter}
          {state}
          {edit}
          {copy}
          {remove}
        </LitRow>
      </OnOver>
    )
  }
  return (
    <OnOver value={setOver}>
      <LitRow width="fill" isLit={isOver}>
        <Column>
          <Row gap={1}>
            {lead}
            {name(wide ? 20 : 14)}
            {instrument(wide ? 14 : 6)}
            {plays}
            {edit}
            {copy}
            {remove}
          </Row>
          <Row gap={2}>
            <Label width={2} />
            {volume}
            {meter}
            {state}
          </Row>
        </Column>
      </LitRow>
    </OnOver>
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
  const hint = useMemo(() => ({ text: colors.textDim }), [colors])
  const bench = useBench()
  const { name, mode, bpm, beatsPerBar, bars, quantize, fade, areas, stems } = bench.bench
  const places = useMemo(() => playsItems(areas), [areas])
  // Arrangements can't be in one.
  const ownPlaces = useMemo(() => places.filter(({ id }) => id !== 'arrangement'), [places])
  const tree = useMemo(() => stemTree({ stems }), [stems])
  /** The arrangements whose stems are not shown. */
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const live = useLive(bpm)
  const tour = useTour(TOUR_STEPS)
  const [volume, setVolume] = useState(START_VOLUME)
  const about = useAbout()
  const [themes, setThemes] = useState(false)
  const [credits, setCredits] = useState(false)
  const [timing, setTiming] = useState(false)
  const [finding, setFinding] = useState(false)
  const [picking, setPicking] = useState(false)
  /** The new loop is to begin with a sound of the user's own. */
  const [withTone, setWithTone] = useState(false)
  const [effects, setEffects] = useState<string | null>(null)
  /** The stem whose loop length is shown. */
  const [measured, setMeasured] = useState<string | null>(null)
  const [wrapped, setWrapped] = useStored('mix-tail', ['on', 'off'], 'off')
  const savingFor = (id: string, before = '') =>
    savingOf(wrapped === 'on', (next) => setWrapped(next ? 'on' : 'off'), (format) => bench.saveLoop(id, format, wrapped === 'on'), bench.loading, before)
  /** A stem that is to be removed from an arrangement, or from all. */
  const [removing, setRemoving] = useState<{ id: string; from: string } | null>(null)
  const { loading, edited, cutFrom } = bench
  const isEditing = edited !== undefined || cutFrom !== undefined
  const empty = stems.length === 0
  // Loops made here fit any tempo, so they say nothing about it. Nor does a recording that loops are cut out of.
  const files = useMemo(() => stems.filter((stem) => !isMade(stem) && cutsFrom({ stems }, assetOf(stem)).length === 0), [stems])
  const canArrange = stems.some((stem) => !stem.arrangement)
  const twice = useMemo(() => doubled({ mode, stems }), [mode, stems])
  const guesses = useMemo(
    () => (finding ? guessGrids(files.map(({ duration }) => duration), beatsPerBar).slice(0, GUESSES) : []),
    [finding, files, beatsPerBar],
  )

  const isFull = useSyncExternalStore(watchFull, () => document.fullscreenElement !== null)
  const toggle = (countIn = 0) => (live.playing ? bench.stop() : bench.play(countIn))
  // An editor has keys of its own for that.
  usePlayKeys(() => toggle(), { enabled: !empty && !isEditing })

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
        { id: 'loop', label: 'New loop...', hint: 'N', disabled: loading },
        { id: 'arrange', label: 'New arrangement...', hint: 'A', disabled: loading || !canArrange },
        { id: 'demo', label: 'Add demo loops', disabled: loading },
      ],
    },
    {
      title: 'Music',
      items: [
        { id: 'play', label: live.playing ? 'Stop' : 'Play', hint: 'Space', disabled: empty },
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
        { id: 'full', label: 'Full screen', glyph: isFull ? '✓' : ' ', disabled: !document.fullscreenEnabled },
        { id: 'tour-start', label: 'Show the tour at the start', glyph: tour.hidden ? ' ' : '✓' },
      ],
    },
    {
      title: 'Help',
      items: [
        { id: 'tour', label: 'Take the tour' },
        { id: 'timing', label: 'BPM, beats and bars' },
        { id: 'line', separator: true },
        { id: 'changes', label: 'What\'s changed' },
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
    loop: () => setPicking(true),
    arrange: bench.newArrangement,
    demo: bench.addDemo,
    play: () => toggle(),
    reset: bench.reset,
    tour: tour.start,
    light: () => colours.setMode(colours.mode === 'light' ? 'dark' : 'light'),
    themes: () => setThemes(true),
    ...Object.fromEntries(FONT_SIZES.map((size) => [`size-${size}`, () => onFontSize(size)])),
    full: () => void (isFull ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}),
    'tour-start': () => tour.setHidden(!tour.hidden),
    timing: () => setTiming(true),
    about: about.show,
    changes: about.show,
  }
  const run = (id: string) => commands[id]?.()
  useShortcut('Ctrl+O', bench.openProject, { enabled: !loading })
  // Also when there is nothing to save, or the browser would save the page.
  useShortcut('Ctrl+S', () => {
    if (!loading && !empty) bench.save()
  })

  useShortcut('n', () => setPicking(true), { enabled: !loading && !isEditing })
  useShortcut('a', bench.newArrangement, { enabled: !loading && !isEditing && canArrange })

  const volumeSlider = (
    <Row gap={2}>
      <Label>Volume</Label>
      <Fader
        name="Volume" width={17} valueWidth={4} min={0} max={1} step={0.01} value={volume} format={percent} start={START_VOLUME}
        onChange={(next) => {
          setVolume(next)
          bench.setVolume(next)
        }}
      />
    </Row>
  )
  const makers = (
    <Row gap={1}>
      <Button disabled={loading} onClick={() => setPicking(true)}> New loop (N) </Button>
      <Button disabled={loading} onClick={bench.pickFiles}> Add files </Button>
      <Button disabled={loading || !canArrange} onClick={bench.newArrangement}>{roomy ? ' New arrangement (A) ' : ' Arrange (A) '}</Button>
    </Row>
  )
  /** `parent`: the arrangement that it is listed in. */
  const stemRow = (stem: BenchStem, { parent, isLast = false, fold }: { parent?: BenchStem; isLast?: boolean; fold?: { isOpen: boolean; onToggle(): void } } = {}) => (
    <StemRow
      key={parent ? `${parent.id}\n${stem.id}` : stem.id}
      stem={stem}
      within={parent?.arrangement && {
        volume: parent.arrangement.tracks.find((track) => track.stem === stem.id)?.volume ?? stem.volume,
        isLast,
        onVolume: (next) => parent.arrangement && bench.changeArrangement(parent.id, setTrackVolume(parent.arrangement, stem.id, next)),
      }}
      fold={fold}
      places={stem.arrangement ? ownPlaces : places}
      live={parent ? liveIn(live, bench.bench, stem.id, parent.id) : live.stems[stem.id]}
      playing={live.playing}
      roomy={roomy && cols >= ONE_ROW_COLS}
      wide={cols >= ROOMY_COLS}
      onChange={(part) => bench.changeStem(stem.id, part)}
      loading={loading}
      onCopy={() => bench.copyStem(stem.id)}
      onRemove={() => (parent ? setRemoving({ id: stem.id, from: parent.id }) : bench.removeStem(stem.id))}
      onEdit={() => {
        setWithTone(false)
        bench.edit(stem.id)
      }}
      onEffects={() => setEffects(stem.id)}
      saving={savingFor(stem.id, 'Save as ')}
    />
  )
  const stemRows = (
    <>
      {empty && (
        <Text>{loading ? 'Loading...' : 'Drop audio files or a saved project here, or add them with the button. Edit > Create loop from audio cuts parts out of a longer recording. No files? Press N to make a loop. Nothing is uploaded.'}</Text>
      )}
      {tree.flatMap(({ stem, inside }) => {
        const isOpen = !folded.has(stem.id)
        const toggleFold = () => setFolded((old) => new Set(isOpen ? [...old, stem.id] : [...old].filter((id) => id !== stem.id)))
        return [
          stemRow(stem, inside.length > 0 ? { fold: { isOpen, onToggle: toggleFold } } : {}),
          ...(isOpen ? inside.map((one, i) => stemRow(one, { parent: stem, isLast: i === inside.length - 1 })) : []),
        ]
      })}
      {twice.map(({ pair, both }) => (
        <Text key={pair.map(({ id }) => id).join(' ')} style={hint}>
          {`${pair.map(stemLabel).join(' and ')} can play together, and both have ${both.map(stemLabel).join(', ')} in them, so you would hear ${both.length === 1 ? 'that' : 'those'} twice.`}
        </Text>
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
          <Button disabled={empty} onClick={() => toggle()}>
            {live.playing ? ' ■ Stop (Space) ' : ' ► Play (Space) '}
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
          <Button disabled={files.length === 0} onClick={() => setFinding(true)}>{roomy ? ' Find BPM... ' : ' Find '}</Button>
        </Row>
        <Beats live={live} beatsPerBar={beatsPerBar} bars={live.playing ? live.bars : bars} />
      </Panel>
      {roomy ? (
        <Panel title="Stems" height="fill" minHeight={7}>
          {makers}
          <Scroll>{stemRows}</Scroll>
        </Panel>
      ) : (
        <Panel title="Stems">
          {makers}
          {stemRows}
        </Panel>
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
          <Fader
            name="Fade" width={roomy ? 23 : 13} min={0} max={4} step={0.01} value={fade} format={seconds} start={MODE_FADE[mode]}
            onChange={(next) => bench.change({ fade: next })}
          />
        </Row>
      </Panel>
      <Panel title="What happened" height={9}>
        <Log log={bench.log} />
      </Panel>
    </>
  )

  const measuredStem = stems.find((stem) => stem.id === measured)
  const effected = stems.find((stem) => stem.id === effects)
  const removed = stems.find(({ id }) => id === removing?.id)
  const removedFrom = stems.find(({ id }) => id === removing?.from)
  const arranger = edited?.arrangement && (
    <ArrangementEditor
      key={edited.id} bench={bench.bench} stem={edited} arrangement={edited.arrangement} playing={live.playing} loading={loading}
      onChange={(arrangement) => bench.changeArrangement(edited.id, arrangement)}
      onRename={(next) => bench.changeStem(edited.id, { name: next })}
      onPlay={() => toggle()} transport={bench.transport}
      saving={savingFor(edited.id)}
      onDone={() => bench.edit(null)}
    />
  )
  const wholeFile = cutFrom && stems.find((stem) => !isMade(stem) && !isCut(stem) && assetOf(stem) === assetOf(cutFrom))
  const cutter = cutFrom && (
    <AudioEditor
      key={assetOf(cutFrom)} bench={bench.bench} stem={cutFrom} playing={live.playing} loading={loading} transport={bench.transport}
      onPlay={() => toggle()} onLoad={bench.loadFile} onCutting={bench.setCutting} onBpm={(next) => bench.change({ bpm: next })}
      onCreate={(from, length) => bench.createCut(cutFrom.id, from, length)} onMove={bench.moveCut}
      onRename={(id, next) => bench.changeStem(id, { name: next })}
      onRemove={(id) => {
        const [used] = arrangementsWith(bench.bench, id)
        if (used) setRemoving({ id, from: used.id })
        else bench.removeStem(id)
      }}
      onWhole={wholeFile && (() => setMeasured(wholeFile.id))} onDone={() => bench.edit(null)}
    />
  )
  const editor = cutter || arranger || edited?.pattern && (
    <LoopEditor
      key={edited.id} bench={bench.bench} stem={edited} pattern={edited.pattern} playing={live.playing} countIn={live.countIn} loading={loading}
      withOthers={bench.withOthers} onWithOthers={bench.setWithOthers}
      onChange={(pattern) => bench.changePattern(edited.id, pattern)}
      onRename={(next) => bench.changeStem(edited.id, { name: next })}
      onPlay={toggle} transport={bench.transport}
      saving={savingFor(edited.id)}
      onCuts={(cuts) => bench.changeStem(edited.id, cuts)} onShare={() => bench.shareEffects(edited.id)} onHold={bench.holdNote}
      onDone={() => bench.edit(null)}
      onTry={bench.tryNotes} onTryNote={(pattern, note) => bench.tryNote(pattern, note, bench.bench)}
      sounds={stems.filter((stem) => stem.id !== edited.id && !isCut(stem)).map((stem) => ({ id: stem.id, name: stemLabel(stem) }))} onLoad={bench.loadSource} startWithTone={withTone}
    />
  )

  return (
    <Column width="fill" height="fill" align="stretch">
      <MetalDefs />
      <MenuBar menus={menus} onSelect={run} status={`${name || 'No name'}${bench.unsaved ? ' (not saved)' : ''}`} />
      {roomy && !editor ? panels : <Scroll><Column width="fill" align="stretch">{editor ?? panels}</Column></Scroll>}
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
        open={removed !== undefined} title="Used in an arrangement" buttons={REMOVE}
        message={removed && removedFrom && `Take ${stemLabel(removed)} only out of ${stemLabel(removedFrom)}, or remove it for good? It is in: ${arrangementsWith(bench.bench, removed.id).map(stemLabel).join(', ')}.`}
        onSelect={(id) => {
          if (removed && removedFrom?.arrangement && id === 'out') bench.changeArrangement(removedFrom.id, removeTrack(removedFrom.arrangement, removed.id))
          if (removed && id === 'go') bench.removeStem(removed.id)
          setRemoving(null)
        }}
        onClose={() => setRemoving(null)}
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
      <Dialog
        open={finding} title="Find BPM" buttons={CLOSE}
        onSelect={() => setFinding(false)} onClose={() => setFinding(false)}
      >
        <Text>
          {guesses.length > 0
            ? `At these, every file is a whole number of bars of ${beatsPerBar}. The likeliest is first, but only your ears can tell.`
            : `No BPM makes every file a whole number of bars of ${beatsPerBar}. Try other beats per bar, or take out files that are not loops.`}
        </Text>
        {guesses.map((guess) => (
          <Button
            key={guess.bpm}
            onClick={() => {
              bench.change(guess)
              setFinding(false)
            }}
          >
            {` ${guess.bpm} BPM, ${guess.bars} ${guess.bars === 1 ? 'bar' : 'bars'}${guess.bpm === bpm ? ' (now)' : ''} `}
          </Button>
        ))}
      </Dialog>
      <Dialog open={picking} title="New loop" buttons={CLOSE} gap={0} onSelect={() => setPicking(false)} onClose={() => setPicking(false)}>
        <Text>What is it to sound like? You can change that later.</Text>
        {PRESETS.map((preset) => (
          <Button
            key={preset.id}
            onClick={() => {
              setPicking(false)
              setWithTone(false)
              bench.newLoop(preset)
            }}
          >
            {preset.name}
          </Button>
        ))}
        <Button
          onClick={() => {
            const base = PRESETS.find(({ id }) => id === OWN_BASE)
            setPicking(false)
            setWithTone(true)
            if (base) bench.newLoop(base)
          }}
        >
          From a sound of your own...
        </Button>
      </Dialog>
      <LengthDialog
        stem={measuredStem} grid={bench.bench} onClose={() => setMeasured(null)}
        onBars={(next) => measured !== null && bench.setLoopBars(measured, next)}
      />
      <EffectsDialog
        stem={effected} onClose={() => setEffects(null)}
        onEffects={(change) => effected && bench.changeStem(effected.id, withEffects(effected, change))}
        onPattern={(pattern) => effected && bench.changeStem(effected.id, { pattern })}
        onCuts={(cuts) => effected && bench.changeStem(effected.id, cuts)} onShare={() => effected && bench.shareEffects(effected.id)}
        onVolume={effected && (effected.plays === 'always' || isInArea(effected.plays)) && arrangementsWith(bench.bench, effected.id).length > 0 ? (next) => bench.changeStem(effected.id, { volume: next }) : undefined}
      />
      <Dialog
        open={timing} title="BPM, beats and bars" message={TIMING_HELP} buttons={CLOSE}
        onSelect={() => setTiming(false)} onClose={() => setTiming(false)}
      />
      <ThemesDialog open={themes} onClose={() => setThemes(false)} colours={colours} />
      <AboutDialog open={about.open} onClose={about.close} />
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
