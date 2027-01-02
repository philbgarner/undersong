# undersong

Adaptive music for web games. A piece of music is a set of stems that play together, and the game's events decide which of
them are heard. Changes wait for the beat, the bar or the loop, then fade.

Plain TypeScript on the Web Audio API, with no dependencies. It knows nothing about any game or UI.

## Use

```ts
import { addRule, addState, addStem, createCue, createEngine } from 'undersong'

let cue = createCue({ bpm: 120, beatsPerBar: 4, bars: 32 })
cue = addStem(cue, { id: 'drums', name: 'Drums', assetId: 'drums' })
cue = addStem(cue, { id: 'bass', name: 'Bass', assetId: 'bass' })
cue = { ...addState(cue, { id: 'base', name: 'Base', mix: { drums: 1 } }), initial: 'base' }
cue = addState(cue, { id: 'crypt', name: 'Crypt', mix: { bass: 1 } })
cue = addRule(cue, { on: 'enter', off: 'leave', target: 'crypt', state: 'crypt', quantize: 'bar', fade: 0.5 })

const engine = createEngine()
engine.setCue(cue)
await engine.setAudio('drums', '/music/drums.ogg')   // a URL, a Blob, bytes or an AudioBuffer
await engine.setAudio('bass', '/music/bass.ogg')

playButton.onclick = () => engine.start()   // browsers allow no sound before a click or key press
engine.send('enter', 'crypt')               // the bass comes in on the next bar
engine.send('leave', 'crypt')               // and goes again
```

## How it decides

- A **state** gives volumes for some of the stems. What it leaves out is decided by the states below it.
- A **rule** ties an event to a state. With `off`, the state is held until that event comes with the same id. Without it, the state stays
  until another such rule goes off.
- The order is: held states by `priority` (equal ones: the latest first), then the state that stayed, then `initial`. A stem that none of
  them mentions is silent.
- Every event works out the whole mix again. Areas can overlap, and going in and out before the bar changes nothing.

Events count while the music is stopped too, so it starts in the right state. `reset()` forgets them.

For an editor, `engine.seek(beat)` goes to a beat of the loop, and `engine.setRange({ from, to })` repeats only those beats.
To play along, `engine.start({ countIn: 4 })` counts four beats before the music, and `engine.setClick(0.5)` clicks on every beat.

## Sections

Layers play side by side. A **section** takes the place of another one, and starts from its beginning when it does.

```ts
cue = addSection(cue, { id: 'calm', name: 'Calm', bars: 16 })
cue = addStem(cue, { name: 'Calm', assetId: 'calm', section: 'calm' })
cue = addState(cue, { id: 'base', name: 'Base', section: 'calm' })
```

- The first active state that names a section decides. A stem of a section is heard while that plays, unless a state gives it another volume.
- Stems without a section play on through every switch.
- `quantize: 'loop'` waits for the end of the loop that plays, `'bar'` only for the bar. With `'now'` and `'beat'` the new section comes in
  mid-bar, as far into its first bar as the music is, so the beat goes on.
- `fade` is a crossfade here. Keep it short, about 0.02: the first beat of the new section is under it.

## Filters, echo and reverb

```ts
cue = updateStem(cue, 'flute', { lowCut: 200, highCut: 4000 })               // in hertz: takes away what is below and above
cue = updateStem(cue, 'flute', {
  echo: { amount: 0.3, beats: 0.75, repeat: 0.4 },                          // how much goes in, from 0 to 1, and how it comes back
  reverb: { amount: 0.5, ...ROOMS.find(({ id }) => id === 'hall').room },   // or seconds, size and highCut (in hertz) of your own
})
```

An echo with `seconds` keeps that pace at any tempo, in place of `beats`.

Every stem has its own. Those that are set alike share one echo or room, which saves work for the computer.

Echo and reverb come after the filters and the fades, so they ring on when a stem or a section goes. So does the tail of a file, when its loop is left right at its end. Left in the middle,
a loop with a tail fades for at least 0.35 s, as its tail can't be told from its notes there. A cue whose stems use none costs nothing extra.

`engine.listen(stem)` is an audio node with what is heard of one stem, to connect to an `AnalyserNode` for a meter. Shared echo and reverb aren't in it.

## Arrangements

An arrangement is a stem that plays other stems, each in its own bars. It is played live, not as a finished mix, so it follows events too.

```ts
cue = addStem(cue, {
  name: 'tide',
  arrangement: {
    bars: 32,
    tracks: [
      { stem: 'pad', volume: 0.5, bars: [0, 1, 2, 3] },
      { stem: 'rain', volume: 0.8, bars: [0, 1, 2, 3, 4, 5], states: ['outdoors'] }, // only while that state is active; `except` is the opposite
    ],
  },
})
```

- States and rules start and stop it like any other stem, and also next to others.
- While it plays, its stems are heard only as a part of it, in its bars. Without it, they play by themselves as their states say.
- Two arrangements that play together both play a stem that they share.
- A track has a volume of its own, and the stem's filters, echo and reverb. Those of the arrangement work on all of it.
- An arrangement can't play another one.
- `chooseStems(cue, ['tide', 'whistle'])` gives the cue with only those, for a level that wants just a part of the music. They still
  follow the events, and one that nothing would start plays from the beginning.
- `heardSounds(cue, [['enter', '1']])` tells what is heard after these events, and how loud.

## Making loops

`undersong/synth` turns notes into a loop. It is an entry of its own, as a game that only plays music doesn't need it.

```ts
import { createPattern, encodeLoop, OPUS_RATE, PRESETS, putNote, renderWithTail } from 'undersong/synth'

let pattern = createPattern(PRESETS.find(({ id }) => id === 'pluck'), { bars: 2 })
pattern = putNote(pattern, { step: 0, length: 4, pitch: 69, volume: 1 })   // a MIDI note number; 4 steps are a beat
const sound = renderWithTail(pattern, { bpm: 120, beatsPerBar: 4 }, OPUS_RATE) // two channels of samples
const file = await encodeLoop(sound, 4 * OPUS_RATE)                          // an ogg file, for a stem with `bars: 2`
```

- `setChord` and `fillChords` write chords in the key of the pattern as ordinary notes. Each one is turned so that its voices move little.
- `copyNotes` takes the notes and chords between two steps. `placeClip` says where they would go, and `pasteNotes` puts them there, also into another loop.
- `notesInBox`, `moveNotes`, `resizeNotes`, `removeNotes` and `copySelected` work on some notes at once, for an editor where notes can be selected.
- `setKey` takes one of the `SCALES`, from pentatonic to whole tone.
- A pattern has an `echo` and a `reverb` like a stem, but they are in its sound. In a kit, `setDrumSend` sets
  how much of one drum goes into each, from 0 to 1, and leaves the others as they sound. `setDrumMuted` silences one, also in files,
  and `drumLevels` tells how loud each is over the loop, for a meter.
- An instrument mixes its `waves` and its `noise`, each with a level and an envelope.
- `resetInstrument` and `resetEffects` go back to what the preset has, for one drum of a kit or for everything.
- `setNoteEffect` gives one note what trackers have: a slide, arpeggio, vibrato, retrigger, volume slide, note cut or note delay.
  `NOTE_EFFECTS` has the limits of each.
- `cutTone` makes a wave out of some milliseconds of any sound. An instrument with that `tone` and the wave `'own'` plays every note with it.
- `renderPattern` mixes what rings on past the end, its tail, into the start of the loop, for a player that only repeats a file. The engine needs
  no such mix: for it, `renderWithTail` puts the tail after the last bar, and `encodeLoop(sound, loopFrames)` makes a file that says where
  the loop ends. `wavFile` can say it too, and `loopSecondsOf` reads it. `mixArrangement` gives a tail with `{ tail: true }`.
- `setHeard` says in which bars of an arrangement a stem plays. `mixArrangement` makes one loop of it, for a file. That is a fixed mix, with
  every track in it whatever its states, and it is turned down where it would be too loud.
- For cutting loops out of a recording, `findTempo` tells its BPM and where a beat is, `spectrogram` how high its sounds are over time, and
  `wholeBars` makes a loop of the beats that were chosen.
- `encodeLoop` uses the browser's own Opus encoder. Where `canEncodeOgg()` says no, there is `wavFile`, with 16 or 24 bits.
- In a project, an asset can have the `pattern` it was made from, so that it can be edited again. A game doesn't need to look at it.

## Projects

A project is one or more cues and the sounds they use. It can be written in two ways, with the same content:

- **A project file**, `name.undersong.zip`: everything in one file. It is a plain zip with `project.json`, the folder
  `audio/`, `sources/` with the sounds that tones were cut from, and `CREDITS.txt` if the composer wrote any credits.
- **The settings alone**, `name.undersong.json`: only that `project.json`, for a game or editor that keeps the sounds itself.

```ts
const file = await packProject(project, audio)           // audio: a Map from asset id to Blob
const { project, audio } = await unpackProject(file)

const text = serializeProject(project)
const settings = parseProject(text)
for (const { id, file } of settings.assets) await engine.setAudio(id, mySoundNamed(file))
engine.setCue(settings.cues[0])
```

`credits`, when there, is what the composer wants to be said about the music: show it in your game. It is in both files, and an edited
`CREDITS.txt` counts for more than the copy in `project.json`.

`sources/` is only for editing: a game needn't read it. `unpackSources` does.

`assets` gives each sound an `id`, which stems use, and its `file` name. Reading checks everything, and throws with what is wrong.

## Audio

- Stems are looped over whole bars. A few milliseconds more or less in a file are put right.
- A file can have a tail after its last bar, such as reverb. It is heard over the start of the loop, but only where the loop was played just
  before. `bars` of a stem says how long the loop is. Without it, that is worked out: 4 bars and a half are 4 bars with a tail.
  More than 4 bars with a tail are taken for 4, 8, 12 and so on.
  `fitLength` tells how far off a file is, and `guessGrids` at which BPMs a set of files fits.
- A stem can be a loop that is cut out of a longer recording: `from` says where it begins, in seconds, and `bars` how long it is. Several
  stems can share one asset, so the recording is loaded only once: `addStem(cue, { name: 'verse', assetId: 'song', from: 12.5, bars: 4 })`.
- Stems may differ in length: a 2-bar loop repeats under a 32-bar one.
- Audio is kept decoded, at about 21 MB per minute of stereo. A phrase that repeats four times in its file is better cut to one.
- Stems add up. Together they shouldn't go over full volume; the engine's own volume is 0.8 by default.

## Studio

Try it at <https://philbgarner.github.io/undersong/>.

A test bench: drop files in, choose which area each one plays in, and press the area buttons as a game would send events.
Without files, make loops there: pick a sound and click notes into a grid. The pencil (B) writes them, the arrow (V) selects and moves them.
The keys A to ' and the row above play the sound like a piano, and Z and X change the octave.
With Record on, on the tab Keys, what you play while the loop plays is written into it as notes.
A click gives the beat there, and a bar is counted in before a recording starts. Both can be switched off.
Space plays and stops. Knobs and faders are dragged, with Shift for small steps, or turned with the arrow keys; a knob takes the wheel too. A double click goes back to the start, and the value can be typed.
One long recording is enough for many loops: Edit > Create loop from audio shows its wave and its frequencies. "Find the beat" lines up the
grid, dragging over beats plays them again and again, and "Create loop" (C) makes a stem of them. The file is in the project only once.
A timeline that is longer than the screen has a scrollbar. Over notes, Shift and the wheel scroll it too.
"New arrangement" puts stems together bar by bar into one longer piece. The list shows its stems inside it.
A stem set to "in arrangement" can be in several, and plays whenever one of them does. One of an area waits for that area there too, and one set to
"never" is silent everywhere. "not in area 1" is the opposite of "in area 1": in arrangements, the stem is silent while that area is on. A stem that is
in no arrangement then plays by itself everywhere else.

```bash
npm install
npm run studio:install   # once
npm run dev
```

Help > What's changed lists the latest changes, which are written in `studio/src/changes.ts`. It opens by itself once after each update.

Files stay in the browser: nothing is uploaded. "Add demo loops" makes some if you have none.

## Commands

```bash
npm test              # the logic
npm run check:audio   # renders the engine in a headless Chromium and Firefox, and measures the samples
npm run typecheck
npm run lint
npm run build         # into dist/
```

`check:audio` needs an installed Chrome or Chromium, and Firefox; `CHROME_PATH` and `FIREFOX_PATH` pick others. `npm run check:audio firefox` uses only
that one. Firefox can't do some of the checks, and skips them.

## Licence

MIT. The studio, which is not part of the package, shows text with the IBM VGA font from atomic-tui, which is CC BY-SA 4.0: VileR,
<https://int10h.org/oldschool-pc-fonts/>.
