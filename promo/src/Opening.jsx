import { Series } from 'remotion'
import { COLD_OPEN_DURATION, ColdOpen } from './scenes/ColdOpen.jsx'
import { HEADLINE_DURATION, Headline } from './scenes/Headline.jsx'
import { LOGO_REVEAL_DURATION, LogoReveal } from './scenes/LogoReveal.jsx'
import { PROBLEM_DURATION, Problem } from './scenes/Problem.jsx'

export const OPENING_DURATION = COLD_OPEN_DURATION + HEADLINE_DURATION + PROBLEM_DURATION + LOGO_REVEAL_DURATION

export function Opening() {
  return (
    <Series>
      <Series.Sequence durationInFrames={COLD_OPEN_DURATION}>
        <ColdOpen />
      </Series.Sequence>
      <Series.Sequence durationInFrames={HEADLINE_DURATION}>
        <Headline />
      </Series.Sequence>
      <Series.Sequence durationInFrames={PROBLEM_DURATION}>
        <Problem />
      </Series.Sequence>
      <Series.Sequence durationInFrames={LOGO_REVEAL_DURATION}>
        <LogoReveal />
      </Series.Sequence>
    </Series>
  )
}
