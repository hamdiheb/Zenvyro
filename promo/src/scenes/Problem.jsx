import { AbsoluteFill, Sequence, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { DarkStage } from '../components/DarkStage.jsx'
import { clamp, colors, sansFont } from '../theme.js'

// Scene 3 (14 s): grammar checkers pass the reply, nobody checks the promise; then labelled example maths.
export const PROBLEM_DURATION = 420

const SPLIT_END = 210

const CHECKS = ['Spelling', 'Grammar', 'Punctuation']

function Card({ title, accent, children, appear }) {
  return (
    <div
      style={{
        width: 760,
        height: 520,
        padding: '42px 48px',
        borderRadius: 32,
        background: 'rgba(255,255,255,0.05)',
        border: `1.5px solid ${accent}55`,
        boxShadow: `0 30px 90px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.08)`,
        backdropFilter: 'blur(8px)',
        opacity: appear,
        transform: `translateY(${interpolate(appear, [0, 1], [60, 0])}px)`,
      }}
    >
      <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: '0.18em', color: accent, marginBottom: 34 }}>{title}</div>
      {children}
    </div>
  )
}

function SplitScreen() {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const left = spring({ frame: frame - 4, fps, config: { damping: 200 } })
  const right = spring({ frame: frame - 14, fps, config: { damping: 200 } })
  const underline = interpolate(frame, [92, 116], [0, 1], clamp)
  const labels = spring({ frame: frame - 118, fps, config: { damping: 14 } })
  const caption = interpolate(frame, [140, 160], [0, 1], clamp)
  const exit = interpolate(frame, [SPLIT_END - 16, SPLIT_END], [1, 0], clamp)

  const underlined = (text) => (
    <span
      style={{
        backgroundImage: `linear-gradient(${colors.danger}, ${colors.danger})`,
        backgroundRepeat: 'no-repeat',
        backgroundPosition: '0 100%',
        backgroundSize: `${underline * 100}% 6px`,
        paddingBottom: 4,
      }}
    >
      {text}
    </span>
  )

  return (
    <AbsoluteFill style={{ opacity: exit, alignItems: 'center', justifyContent: 'center', gap: 34 }}>
      <div style={{ display: 'flex', gap: 60 }}>
        <Card title="GRAMMAR CHECK" accent={colors.success} appear={left}>
          {CHECKS.map((label, index) => {
            const tick = spring({ frame: frame - 30 - index * 14, fps, config: { damping: 12 } })
            return (
              <div
                key={label}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 44, marginBottom: 36 }}
              >
                <span style={{ color: colors.textLight }}>{label}</span>
                <span
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: '50%',
                    background: colors.success,
                    display: 'grid',
                    placeItems: 'center',
                    fontSize: 38,
                    fontWeight: 800,
                    color: colors.night,
                    transform: `scale(${tick})`,
                  }}
                >
                  ✓
                </span>
              </div>
            )
          })}
          <div
            style={{
              marginTop: 18,
              display: 'inline-block',
              padding: '12px 26px',
              borderRadius: 999,
              background: `${colors.success}22`,
              color: colors.success,
              fontSize: 32,
              fontWeight: 700,
              opacity: interpolate(frame, [76, 90], [0, 1], clamp),
            }}
          >
            Looks perfect
          </div>
        </Card>

        <Card title="WHAT IT PROMISES" accent={colors.danger} appear={right}>
          <div style={{ fontSize: 46, lineHeight: 1.45, color: colors.textLight, fontWeight: 500 }}>
            “Don’t worry, we’ll {underlined('definitely refund you tomorrow')}. Your package {underlined('should arrive soon')}.”
          </div>
          <div style={{ display: 'flex', gap: 18, marginTop: 40 }}>
            {['Refund promised', 'Delivery date implied'].map((label) => (
              <span
                key={label}
                style={{
                  padding: '12px 24px',
                  borderRadius: 999,
                  background: `${colors.danger}26`,
                  color: '#ff8a8a',
                  fontSize: 30,
                  fontWeight: 700,
                  transform: `scale(${labels})`,
                }}
              >
                ⚠ {label}
              </span>
            ))}
          </div>
        </Card>
      </div>
      <div style={{ fontSize: 50, fontWeight: 700, color: colors.textLight, opacity: caption, letterSpacing: '-0.01em' }}>
        Spell checkers fix spelling. <span style={{ color: '#ff8a8a' }}>Nobody checks what your replies promise.</span>
      </div>
    </AbsoluteFill>
  )
}

function Counter({ from = 0, to, start, duration = 30, format = (value) => value.toLocaleString('en-GB') }) {
  const frame = useCurrentFrame()
  const value = Math.round(interpolate(frame, [start, start + duration], [from, to], clamp))
  return <>{format(value)}</>
}

function ExampleMaths() {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const rows = [
    { start: 22, big: <Counter to={2000} start={22} />, text: 'chats a month', color: colors.textLight },
    { start: 62, big: '1 in 100', text: 'makes a risky promise', color: colors.textLight },
    { start: 102, big: <>= <Counter to={20} start={102} duration={24} /></>, text: 'promises you never meant to make', color: '#ff8a8a' },
  ]
  const fade = interpolate(frame, [0, 14, 196, 210], [0, 1, 1, 0], clamp)

  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', opacity: fade }}>
      <div style={{ width: 1420 }}>
        <div
          style={{
            display: 'inline-block',
            padding: '10px 26px',
            borderRadius: 999,
            border: `2px solid ${colors.aiEnd}`,
            color: colors.aiEnd,
            fontSize: 28,
            fontWeight: 700,
            letterSpacing: '0.22em',
            marginBottom: 40,
          }}
        >
          EXAMPLE
        </div>
        {rows.map((row) => {
          const appear = spring({ frame: frame - row.start, fps, config: { damping: 200 }, durationInFrames: 22 })
          return (
            <div
              key={row.start}
              style={{
                display: 'grid',
                gridTemplateColumns: '560px 1fr',
                alignItems: 'baseline',
                marginBottom: 26,
                opacity: appear,
                transform: `translateX(${interpolate(appear, [0, 1], [-60, 0])}px)`,
              }}
            >
              <span
                style={{
                  fontSize: 128,
                  fontWeight: 800,
                  letterSpacing: '-0.035em',
                  color: row.color,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {row.big}
              </span>
              <span style={{ fontSize: 48, color: colors.textMuted, fontWeight: 500 }}>{row.text}</span>
            </div>
          )
        })}
      </div>
    </AbsoluteFill>
  )
}

export function Problem() {
  const frame = useCurrentFrame()
  return (
    <DarkStage glow={frame < SPLIT_END ? colors.aiStart : colors.danger} seed="problem">
      <AbsoluteFill style={{ fontFamily: sansFont }}>
        {frame < SPLIT_END ? (
          <SplitScreen />
        ) : (
          // Restarts the frame count for the second half of the scene.
          <Sequence from={SPLIT_END}>
            <ExampleMaths />
          </Sequence>
        )}
      </AbsoluteFill>
    </DarkStage>
  )
}
