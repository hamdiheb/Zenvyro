import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { DarkStage } from '../components/DarkStage.jsx'
import { clamp, colors, sansFont, serifFont } from '../theme.js'

// Scene 2 (12 s): the public Air Canada chatbot case as a newspaper card.
// Check the date, wording and citation against the published decision before the final render.
export const HEADLINE_DURATION = 360

const HEADLINE = 'Tribunal orders an airline to honour a refund its chatbot promised'.split(' ')
// Words from "honour" onwards get the red marker circle.
const CIRCLED_FROM = HEADLINE.indexOf('honour')

export function Headline() {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()

  const rise = spring({ frame, fps, config: { damping: 200 }, durationInFrames: 40 })
  const push = interpolate(frame, [0, HEADLINE_DURATION], [1, 1.08])
  const marker = interpolate(frame, [150, 190], [0, 1], clamp)
  const source = interpolate(frame, [120, 140], [0, 1], clamp)
  const exit = interpolate(frame, [HEADLINE_DURATION - 22, HEADLINE_DURATION], [0, 1], clamp)

  return (
    <DarkStage glow={colors.aiEnd} seed="headline">
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', perspective: 1800 }}>
        <div
          style={{
            width: 1360,
            padding: '48px 72px 56px',
            background: colors.paper,
            backgroundImage:
              'repeating-linear-gradient(0deg, rgba(0,0,0,0.018) 0 2px, transparent 2px 5px), radial-gradient(ellipse at 30% 20%, rgba(255,255,255,0.6), transparent 60%)',
            color: colors.paperInk,
            borderRadius: 6,
            boxShadow: '0 50px 140px rgba(0,0,0,0.6)',
            transform: `translateY(${interpolate(rise, [0, 1], [500, 0])}px) rotateX(${interpolate(rise, [0, 1], [35, 6])}deg) rotateZ(-1.6deg) scale(${push + exit * 1.6})`,
            opacity: rise * (1 - exit),
            fontFamily: sansFont,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 24,
              fontWeight: 700,
              letterSpacing: '0.22em',
              paddingBottom: 18,
              borderBottom: `3px solid ${colors.paperInk}`,
            }}
          >
            <span>TRIBUNAL DECISION</span>
            <span>14/02/2024</span>
          </div>
          <div style={{ height: 3, background: colors.paperInk, marginTop: 5, opacity: 0.5 }} />

          <h1
            style={{
              fontFamily: serifFont,
              fontSize: 92,
              lineHeight: 1.08,
              fontWeight: 800,
              margin: '34px 0 30px',
              letterSpacing: '-0.015em',
            }}
          >
            {HEADLINE.map((word, index) => {
              const appear = spring({ frame: frame - 18 - index * 5, fps, config: { damping: 200 }, durationInFrames: 20 })
              const isCircled = index >= CIRCLED_FROM
              return (
                <span
                  key={`${word}-${index}`}
                  style={{
                    display: 'inline-block',
                    marginRight: '0.24em',
                    opacity: appear,
                    transform: `translateY(${interpolate(appear, [0, 1], [24, 0])}px)`,
                    backgroundImage: isCircled ? `linear-gradient(${colors.danger}, ${colors.danger})` : undefined,
                    backgroundRepeat: 'no-repeat',
                    backgroundPosition: '0 88%',
                    backgroundSize: isCircled ? `${marker * 100}% 8px` : undefined,
                  }}
                >
                  {word}
                </span>
              )
            })}
          </h1>

          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 26, opacity: source, color: '#4a463c' }}>
            <span>The chatbot was polite. It was also wrong.</span>
            <span style={{ fontStyle: 'italic' }}>Moffatt v. Air Canada, 2024 BCCRT 149</span>
          </div>
        </div>
      </AbsoluteFill>
    </DarkStage>
  )
}
