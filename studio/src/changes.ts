// What is new, for the About dialog. Every update adds to it, the latest first.

export interface Update {
  /** Never changes: the browser remembers the last one that was shown. */
  id: string
  title: string
  changes: readonly string[]
}

export const UPDATES: readonly [Update, ...Update[]] = [
  {
    id: 'windows-and-meters',
    title: 'Version 0.6.0, January 2027',
    changes: [
      'View opens windows that stay over the screen while you work: Scope, Mixer, Effects, Synth, Keyboard and Log. Drag one by its title to the left, right or bottom edge to dock it. Each screen remembers its own.',
      'The circle before a stem selects it: the windows are about that stem. Edit > Effects opens the Effects window.',
      'The volume is in the menu bar on every screen, with a level meter in it. Its light says that it was too loud.',
      'Stems have M (mute), S (solo) and a real level meter. Both are only for listening: they are not saved. Shift+click on S adds another.',
      'A drum kit has M, S and a meter on each row. Click a drum\'s name for its synth, echo and reverb together. A muted drum stays muted, in files too.',
      'Settings > "M lights up when on" turns the light of M around.',
      'Noise is now a layer next to the waves, with Tone and Noise knobs and an envelope of its own.',
      'Echo > Time > No Sync gives the echo any pace, from 1 ms to 3 s.',
      'Bright of the reverb is now a low-pass filter on the reverb alone. Older projects open, and their reverb sounds a little different.',
      'Turning a knob no longer plays a note.',
      'Switching areas no longer cuts off the echo and reverb of a loop that has just ended: they ring out over the next one. In the middle of a loop, it fades a little more slowly.',
      'For games: the project format is now version 3, so a game needs undersong 0.6.0 to open what this studio saves.',
      'For editors: engine.listen(stem) is what is heard of a stem, for a meter.',
    ],
  },
  {
    id: 'loops-from-audio',
    title: 'Version 0.5.0, January 2027',
    changes: [
      'Edit > Create loop from audio cuts loops out of a recording, in a timeline with its wave and its frequencies. "Find the beat" lines up the grid. The file is in the project only once.',
      '"Loop length..." is now the button "Whole file..." on that screen.',
      'Timelines that are longer than the screen have a horizontal scrollbar: notes, arrangements and audio.',
      'A copy of a file shares its audio, so that it is saved only once.',
      'Help > What\'s changed shows this list. It also opens by itself once after each update.',
      'For games: a stem can play a part of an asset, with "from". Older versions ignore that, and play the recording from its start.',
      'For editors: findTempo, spectrogram and wholeBars in undersong/synth.',
    ],
  },
]
