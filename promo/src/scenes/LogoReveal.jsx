import { AbsoluteFill, interpolate, interpolateColors, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { DarkStage } from '../components/DarkStage.jsx'
import { clamp, colors, sansFont } from '../theme.js'

// Scene 4 (6 s): the red promise underline draws itself into the Zenvyro "Z", then the tagline.
export const LOGO_REVEAL_DURATION = 180

const MARK_SIZE = 260
// The mark's own path from frontend/public/zenvyro-mark.svg (32 x 32 box).
const Z_PATH = 'M10 10.5h12L10.5 21.5H22'

export function LogoReveal() {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()

  const line = interpolate(frame, [0, 16], [0, 1], clamp)
  const gather = spring({ frame: frame - 16, fps, config: { damping: 200 }, durationInFrames: 22 })
  const tile = spring({ frame: frame - 30, fps, config: { damping: 13, stiffness: 120 } })
  const draw = interpolate(frame, [34, 58], [0, 1], clamp)
  const strokeColor = interpolateColors(frame, [30, 50], [colors.danger, '#ffffff'])
  const slide = spring({ frame: frame - 54, fps, config: { damping: 200 }, durationInFrames: 30 })
  const sweep = interpolate(frame, [70, 100], [-120, 220], clamp)
  const tagline = 'Support that keeps its promises.'.split(' ')

  return (
    <DarkStage glow={colors.primary} seed="logo">
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', fontFamily: sansFont }}>
        {/* The underline from scene 3, shrinking toward the logo. */}
        <div
          style={{
            position: 'absolute',
            height: 8,
            borderRadius: 8,
            width: interpolate(gather, [0, 1], [1100 * line, 0]),
            background: colors.danger,
            boxShadow: `0 0 30px ${colors.danger}`,
            opacity: 1 - gather,
          }}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: 56, transform: `translateX(${interpolate(slide, [0, 1], [0, -40])}px)` }}>
          <div
            style={{
              position: 'relative',
              width: MARK_SIZE,
              height: MARK_SIZE,
              transform: `scale(${tile}) rotate(${interpolate(tile, [0, 1], [-12, 0])}deg)`,
              filter: `drop-shadow(0 30px 80px ${colors.primary}88)`,
              overflow: 'hidden',
              borderRadius: MARK_SIZE * (9 / 32),
            }}
          >
            <svg viewBox="0 0 32 32" width={MARK_SIZE} height={MARK_SIZE}>
              <defs>
                <linearGradient id="promoMarkGradient" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#5B5BF6" />
                  <stop offset="1" stopColor="#A78BFA" />
                </linearGradient>
              </defs>
              <rect width="32" height="32" rx="9" fill="url(#promoMarkGradient)" />
              <path
                d={Z_PATH}
                fill="none"
                stroke={strokeColor}
                strokeWidth={3}
                strokeLinecap="round"
                strokeLinejoin="round"
                pathLength={1}
                strokeDasharray={1}
                strokeDashoffset={1 - draw}
              />
            </svg>
            <div
              style={{
                position: 'absolute',
                top: -40,
                bottom: -40,
                width: 70,
                left: sweep,
                transform: 'rotate(18deg)',
                background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.45), transparent)',
              }}
            />
          </div>

          <div style={{ overflow: 'hidden', width: interpolate(slide, [0, 1], [0, 800]) }}>
            <div style={{ fontSize: 190, fontWeight: 800, letterSpacing: '-0.045em', color: 'white', whiteSpace: 'nowrap' }}>Zenvyro</div>
          </div>
        </div>

        <div style={{ position: 'absolute', top: 720, display: 'flex', gap: 18, fontSize: 60, fontWeight: 600, color: colors.textLight }}>
          {tagline.map((word, index) => {
            const appear = spring({ frame: frame - 82 - index * 5, fps, config: { damping: 200 }, durationInFrames: 20 })
            const isKey = word.startsWith('promises')
            return (
              <span
                key={word}
                style={{
                  opacity: appear,
                  transform: `translateY(${interpolate(appear, [0, 1], [28, 0])}px)`,
                  color: isKey ? colors.aiEnd : undefined,
                }}
              >
                {word}
              </span>
            )
          })}
        </div>
      </AbsoluteFill>
    </DarkStage>
  )
}
