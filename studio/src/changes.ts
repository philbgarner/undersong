// What is new, for the About dialog. Every update adds to it, the latest first.

export interface Update {
  /** Never changes: the browser remembers the last one that was shown. */
  id: string
  title: string
  changes: readonly string[]
}

export const UPDATES: readonly [Update, ...Update[]] = [
  {
    id: 'loops-from-audio',
    title: 'January 2027, after version 0.4.0',
    changes: [
      'Edit > Create loop from audio cuts loops out of a recording, in a timeline with its wave and its frequencies. "Find the beat" lines up the grid. The file is in the project only once.',
      '"Loop length..." is now the button "Whole file..." on that screen.',
      'Timelines that are longer than the screen have a horizontal scrollbar: notes, arrangements and audio.',
      'A copy of a file shares its audio, so that it is saved only once.',
      'Help > What\'s changed shows this list. It also opens by itself once after each update.',
      'For games: a stem can play a part of an asset, with "from". Version 0.4.0 ignores that, and plays the recording from its start.',
      'For editors: findTempo, spectrogram and wholeBars in undersong/synth.',
    ],
  },
]
