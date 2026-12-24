import { AbsoluteFill, interpolate, random, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { DarkStage } from '../components/DarkStage.jsx'
import { clamp, colors, sansFont } from '../theme.js'

// Scene 1 (8 s): an agent types a risky promise, it heats up, cracks and is stamped SENT.
export const COLD_OPEN_DURATION = 240

const MESSAGE = "Don't worry, we'll definitely refund you tomorrow."
const RISKY = 'definitely refund you tomorrow'
const RISKY_START = MESSAGE.indexOf(RISKY)
const RISKY_END = RISKY_START + RISKY.length

// Crack lines radiating from the impact point, in the bubble's 0..100 box.
const CRACKS = [
  'M70 48 L76 30 L80 22 L88 6',
  'M70 48 L84 44 L95 50 L100 47',
  'M70 48 L74 64 L71 78 L77 96',
  'M70 48 L58 58 L50 56 L40 70',
  'M70 48 L62 36 L54 33 L47 18',
  'M76 30 L82 34',
  'M74 64 L83 70',
]

export function ColdOpen() {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()

  const enter = spring({ frame: frame - 6, fps, config: { damping: 200 }, durationInFrames: 45 })
  const typedCount = Math.floor(interpolate(frame, [32, 138], [0, MESSAGE.length], clamp))
  const heat = interpolate(frame, [150, 172], [0, 1], clamp)
  const crack = interpolate(frame, [186, 198], [0, 1], clamp)
  const stamp = spring({ frame: frame - 194, fps, config: { damping: 11, stiffness: 170, mass: 0.6 } })
  const shakeLeft = Math.max(0, 1 - (frame - 194) / 16)
  const shake = frame >= 194 ? (random(`shake-${frame}`) - 0.5) * 26 * shakeLeft : 0
  const push = interpolate(frame, [0, COLD_OPEN_DURATION], [1, 1.13])
  const fade = interpolate(frame, [0, 16, COLD_OPEN_DURATION - 12, COLD_OPEN_DURATION], [0, 1, 1, 0], clamp)
  const isTyping = typedCount < MESSAGE.length
  const caretVisible = isTyping || Math.floor(frame / 15) % 2 === 0

  const typed = MESSAGE.slice(0, typedCount)
  const before = typed.slice(0, RISKY_START)
  const risky = typed.slice(RISKY_START, RISKY_END)
  const after = typed.slice(RISKY_END)

  return (
    <DarkStage glow={heat > 0 ? colors.danger : colors.primary} seed="cold-open">
      <AbsoluteFill
        style={{
          opacity: fade,
          perspective: 1600,
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: sansFont,
        }}
      >
        <div
          style={{
            transform: `translate(${shake}px, ${shake * 0.6}px) scale(${push}) translateZ(${interpolate(enter, [0, 1], [-700, 0])}px) rotateY(${interpolate(enter, [0, 1], [-28, -9])}deg) rotateX(${interpolate(enter, [0, 1], [10, 4])}deg)`,
            opacity: enter,
            transformStyle: 'preserve-3d',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 18, marginBottom: 22, color: colors.textMuted, fontSize: 28 }}>
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: '50%',
                background: `linear-gradient(135deg, ${colors.aiStart}, ${colors.aiEnd})`,
                color: 'white',
                display: 'grid',
                placeItems: 'center',
                fontWeight: 700,
              }}
            >
              A
            </div>
            <span style={{ color: colors.textLight, fontWeight: 600 }}>Support agent</span>
            <span>· Online shop · 14:02</span>
          </div>

          <div
            style={{
              position: 'relative',
              width: 1180,
              minHeight: 210,
              padding: '44px 56px',
              borderRadius: 40,
              borderBottomLeftRadius: 10,
              background: `linear-gradient(135deg, ${colors.primary}, ${colors.aiStart})`,
              boxShadow: `0 40px 120px rgba(0,0,0,0.55), 0 0 ${80 * heat}px ${colors.danger}66`,
              color: 'white',
              fontSize: 66,
              lineHeight: 1.28,
              fontWeight: 600,
              letterSpacing: '-0.01em',
            }}
          >
            <span>{before}</span>
            <span
              style={{
                backgroundImage: `linear-gradient(${colors.danger}, ${colors.danger})`,
                backgroundRepeat: 'no-repeat',
                backgroundSize: `${heat * 100}% 100%`,
                WebkitBoxDecorationBreak: 'clone',
                boxDecorationBreak: 'clone',
                borderRadius: 10,
                padding: '0 6px',
                margin: '0 -6px',
                textShadow: heat > 0.5 ? '0 0 24px rgba(255,255,255,0.45)' : undefined,
              }}
            >
              {risky}
            </span>
            <span>{after}</span>
            <span style={{ opacity: caretVisible && frame < 186 ? 1 : 0, marginLeft: 4, fontWeight: 300 }}>|</span>

            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible' }}
            >
              {CRACKS.map((path) => (
                <path
                  key={path}
                  d={path}
                  pathLength={1}
                  fill="none"
                  stroke="rgba(255,255,255,0.9)"
                  strokeWidth={0.28}
                  strokeDasharray={1}
                  strokeDashoffset={1 - crack}
                  style={{ filter: 'drop-shadow(0 0 4px rgba(0,0,0,0.8))' }}
                />
              ))}
            </svg>

            <div
              style={{
                position: 'absolute',
                right: -10,
                bottom: -125,
                padding: '6px 34px',
                border: `9px solid ${colors.danger}`,
                borderRadius: 18,
                color: colors.danger,
                background: 'rgba(11,12,20,0.55)',
                fontSize: 120,
                fontWeight: 800,
                letterSpacing: '0.12em',
                transform: `rotate(-11deg) scale(${interpolate(stamp, [0, 1], [2.8, 1])})`,
                opacity: Math.min(1, stamp * 3),
                boxShadow: `0 0 60px ${colors.danger}55`,
              }}
            >
              SENT
            </div>
          </div>
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ background: 'white', opacity: interpolate(frame, [194, 196, 204], [0, 0.35, 0], clamp) }} />
    </DarkStage>
  )
}
