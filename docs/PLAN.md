# Plan

`undersong` becomes a dependency of ac-dc-edit, which will have its own UI to manage the music. The studio is where it is tried out first.

1. **Layers** (done): one cue, stems that fade in and out on the beat, bar or loop, and the studio.
2. **Sections** (done): switch between whole loops on the beat, bar or loop, with a short crossfade. Layers and sections can be combined.
3. **Rules and saving:**
   - Saving (done): a project file with the audio, and the settings alone for a game with its own sounds. One versioned format.
   - A rule editor in the studio, for any event, state and priority. Until then it only opens projects that its area buttons can show.
4. **ac-dc-edit:** a music panel there, and the runtime sending its events here. An area trigger there reports `leave` only when a link listens
   to it, so either the runtime changes or levels use a Broadcast for each.
5. **Later:** one-shot stingers, tempo changes, effects.

Open: the music so far repeats a phrase of 16 s or less four times per file. Shorter files would take a quarter of the memory.
