# Plan

`undersong` becomes a dependency of ac-dc-edit, which will have its own UI to manage the music. The studio is where it is tried out first.

1. **Layers** (done): one cue, stems that fade in and out on the beat, bar or loop, and the studio.
2. **Sections** (done): switch between whole loops on the beat, bar or loop, with a short crossfade. Layers and sections can be combined.
3. **Rules and saving:**
   - Saving (done): a project file with the audio, and the settings alone for a game with its own sounds. One versioned format.
   - A rule editor in the studio, for any event, state and priority. Until then it only opens projects that its area buttons can show.
4. **Making loops,** before the rule editor:
   - Find BPM (done): the studio suggests tempos from the lengths of the files.
   - Echo and reverb (done): each stem and loop has its own, and each drum an amount. Stems that are set alike share one.
   - Low cut and high cut (done): two filters per stem, which arrangements use too.
   - A synth in the library and a note grid in the studio (done): its loops are ordinary stems. The presets still need a composer's ear.
   - Chords in the key of a loop, an envelope that can be drawn, and a short piece of any sound as the wave (done).
   - Selecting notes to move, copy and stretch them, and a piano on the computer's keys to try a sound or to
     record a melody while the loop plays to a click with a count-in (done). Not yet: MIDI keyboards.
   - The synth's front (done): all settings of an instrument as knobs and faders, after the musician's drawing.
   - Effects for single notes, as in a tracker (done). Not yet: a note that plays only in some rounds, or from the middle of a sound.
   - Arrangements (done): stems put together bar by bar, played live, so that a stem of an area comes and goes with it. Not yet: an arrangement in
     another one.
   - Loops cut out of one recording (done): picked by their beats in a picture of the sound, and played from the one file. Not yet: a recording
     at another tempo than the project, or loops that are not whole bars.
   - Meters, a scope, a mixer and windows that can be docked (done). Mute and solo of stems are only for listening. Not yet: the echo and
     reverb of loops made here as live effects, which would let them ring on also where a loop is left in the middle.
   - Saving them as ogg (done): measured in Chromium only. Other browsers get WAV if they have no Opus encoder.
5. **ac-dc-edit** plays projects since `v0.1.0`, and there the map designer chooses which arrangements and stems of a piece play
   on a level. It needs `v0.3.0` for version 2 of the project format,
   `v0.4.0` for stems that are silent in one area (older ones ignore that), and `v0.5.0` for loops cut out of a recording
   (`from` of a stem; older ones play the recording from its start instead). It needs `v0.6.0` for version 3 of the
   format, which the studio writes now (versions 2 and 3 can be read). A change of the format needs a new release
   for it at the same time.
6. **Later:** one-shot stingers, tempo changes, effects that change with the area, playing an arrangement by hand.

Open: the music so far repeats a phrase of 16 s or less four times per file. Shorter files would take a quarter of the memory.
