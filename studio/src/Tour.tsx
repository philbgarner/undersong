import { Button, Checkbox, Row, Spacer, Text } from 'atomic-tui/react'
import { Window } from './frames.ts'
import type { TourStep, useTour } from './useTour.ts'

export const TOUR_STEPS: readonly TourStep[] = [
  {
    title: 'Welcome',
    text: 'Here you try out music that changes with the game. The tour stays open while you work, so do each step as you read it. Drag this window by its title if it is in the way.',
  },
  {
    title: 'Add your music',
    text: 'Drop your audio files on the page, or choose File > Add audio files. Use stems: parts of one piece, such as drums and bass, with the same tempo and start. No files yet? Choose File > Add demo loops, or make your own with File > New loop.',
  },
  {
    title: 'Make your own',
    text: 'File > New loop (N) asks for a sound, then shows a grid. Pencil (B) adds notes, Arrow (V) selects and moves them. "chords" builds a progression: press 1 to 7. The tabs below have the synth, its effects, and a piano: play it with A to L. In a drum kit, click the name of a drum for its sound. Done brings you back; Edit > Notes opens it again.',
  },
  {
    title: 'Cut up a recording',
    text: 'One long file is enough for many loops. Add it, then choose Edit > Create loop from audio. "Find the beat" lines up the grid. Drag over the beats you want, listen, and press Create loop (C). Each loop is a stem for your arrangements, and the file is kept only once.',
  },
  {
    title: 'Set the time',
    text: 'Under "Time", enter the BPM (how fast it is) and the beats per bar (nearly always 4). Not sure of the BPM? "Find BPM" offers those that fit your files. Help > BPM, beats and bars explains the words.',
  },
  {
    title: 'Choose where stems play',
    text: 'The first stem always plays, and the next ones each get an area of the game. Change that with the list beside each stem: "in arrangement" plays it only as a part of those. "+ Area" adds more areas. Click a name to change it. The fader is its volume. M mutes it and S plays it alone, only for you to listen. View has more windows, such as Effects: drag one to an edge to dock it.',
  },
  {
    title: 'Play and trigger',
    text: 'Press Play (Space), then "Enter area 1" (1). Its stem comes in on the next bar. Press it again to leave. You can be in several areas at once. "Change on the" and "Fade" set when and how fast stems change.',
  },
  {
    title: 'Layers or loops',
    text: 'An area can add its stems to the others, or switch to them: then the old loop stops and the new one starts from its beginning. Use that for files that are different parts of a song. Keep the fade short.',
  },
  {
    title: 'Arrange',
    text: 'File > New arrangement (A) puts your stems together into one longer loop. Click the bars where each one plays. The list then shows them inside it. Set a stem to "in arrangement" to use it in several: it plays whenever one of them does. One set to an area waits for that area there too, and "not in area 1" keeps it out while that is on.',
  },
  {
    title: 'Save it',
    text: 'File > Save puts your music and settings in one file. Open it with File > Open, or drop it on the page. Export settings leaves the audio out, for a game that has its own. Credits... is for who made the music. Help > Take the tour opens this again.',
  },
]

export function Tour({ tour }: { tour: ReturnType<typeof useTour> }) {
  const { step, number, count, isFirst, isLast } = tour
  if (!step) return null
  return (
    <Window open={tour.open} onClose={tour.close} title={`Tour ${number}/${count}: ${step.title}`} at="right" x={2} width={48} height={13} padding={1}>
      <Text height="fill">{step.text}</Text>
      <Checkbox value={tour.hidden} onChange={tour.setHidden}>Don't show tour again</Checkbox>
      <Row gap={2}>
        <Button disabled={isFirst} onClick={tour.back}> Back </Button>
        <Spacer />
        <Button onClick={isLast ? tour.close : tour.next}>{isLast ? ' Done ' : ' Next '}</Button>
      </Row>
    </Window>
  )
}
