import { Composition } from 'remotion'
import { Opening, OPENING_DURATION } from './Opening.jsx'
import { VIDEO } from './theme.js'

// Scenes 1 to 4 of SCRIPT.md: cold open, headline, problem, logo reveal.
export function Root() {
  return (
    <Composition
      id="Opening"
      component={Opening}
      durationInFrames={OPENING_DURATION}
      fps={VIDEO.fps}
      width={VIDEO.width}
      height={VIDEO.height}
    />
  )
}
