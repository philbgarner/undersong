import { Button, Checkbox, Row, Spacer, Text, Window } from 'atomic-tui/react'
import type { TourStep, useTour } from './useTour.ts'

export const TOUR_STEPS: readonly TourStep[] = [
  {
    title: 'Welcome',
    text: 'Here you try out music that changes with the game. The tour stays open while you work, so do each step as you read it. Drag this window by its title if it is in the way.',
  },
  {
    title: 'Add your music',
    text: 'Drop your audio files on the page, or choose File > Add audio files. Use stems: parts of one piece, such as drums and bass, with the same tempo and start. No files yet? Choose File > Add demo tones.',
  },
  {
    title: 'Set the time',
    text: 'Under "Time", enter the BPM and the beats per bar of your music. "What happened" warns you when a file is not a whole number of bars long. Then the BPM is probably wrong.',
  },
  {
    title: 'Choose where stems play',
    text: 'The first stem always plays, and the next ones each get an area of the game. Change that with the list beside each stem. "+ Area" adds more areas. The slider is its volume.',
  },
  {
    title: 'Play and trigger',
    text: 'Press Play (P), then "Enter area 1" (1). Its stem comes in on the next bar. Press it again to leave. You can be in several areas at once. "Change on the" and "Fade" set when and how fast stems change.',
  },
  {
    title: 'Layers or loops',
    text: 'An area can add its stems to the others, or switch to them: then the old loop stops and the new one starts from its beginning. Use that for files that are different parts of a song. Keep the fade short.',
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
