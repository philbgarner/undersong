# Plan

`undersong` becomes a dependency of ac-dc-edit, which will have its own UI to manage the music. The studio is where it is tried out first.

1. **Layers** (done): one cue, stems that fade in and out on the beat, bar or loop, and the studio.
2. **Sections** (done): switch between whole loops on the beat, bar or loop, with a short crossfade. Layers and sections can be combined.
3. **Rules and saving:**
   - Saving (done): a project file with the audio, and the settings alone for a game with its own sounds. One versioned format.
   - A rule editor in the studio, for any event, state and priority. Until then it only opens projects that its area buttons can show.
4. **Making loops,** before the rule editor:
   - Find BPM (done): the studio suggests tempos from the lengths of the files.
   - Echo and reverb (done): an amount per stem, and one echo and one room per cue.
   - Low cut and high cut (done): two filters per stem, which compositions use too.
   - A synth in the library and a note grid in the studio (done): its loops are ordinary stems. The presets still need a composer's ear.
   - Chords in the key of a loop, an envelope that can be drawn, and a short piece of any sound as the wave (done).
   - Effects for single notes, as in a tracker (done). Not yet: a note that plays only in some rounds, or from the middle of a sound.
   - Compositions (done): stems put together bar by bar into one longer loop, which is a stem again. Not yet: a composition in another one.
   - Saving them as ogg (done): measured in Chromium only. Other browsers get WAV if they have no Opus encoder.
5. **ac-dc-edit:** a music panel there, and the runtime sending its events here. An area trigger there reports `leave` only when a link listens
   to it, so either the runtime changes or levels use a Broadcast for each.
6. **Later:** one-shot stingers, tempo changes, effects that change with the area.

Open: the music so far repeats a phrase of 16 s or less four times per file. Shorter files would take a quarter of the memory.
