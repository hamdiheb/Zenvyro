import { AbsoluteFill, random, useCurrentFrame, useVideoConfig } from 'remotion'
import { colors } from '../theme.js'

const PARTICLE_COUNT = 46

const GRAIN =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'>" +
  "<filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/></filter>" +
  "<rect width='100%' height='100%' filter='url(%23n)'/></svg>\")"

// Dark cinematic background: soft glow, drifting dust, film grain and a vignette.
export function DarkStage({ children, glow = colors.primary, seed = 'stage' }) {
  const frame = useCurrentFrame()
  const { width, height } = useVideoConfig()

  return (
    <AbsoluteFill
      style={{ background: `radial-gradient(ellipse at 50% 42%, ${colors.nightRaised} 0%, ${colors.night} 68%)` }}
    >
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 50% 46%, ${glow}33 0%, transparent 42%)`,
          opacity: 0.8 + Math.sin(frame / 24) * 0.2,
        }}
      />
      {Array.from({ length: PARTICLE_COUNT }, (_, index) => {
        const speed = 0.25 + random(`${seed}-speed-${index}`) * 0.9
        const size = 1.5 + random(`${seed}-size-${index}`) * 3
        const x = random(`${seed}-x-${index}`) * width + Math.sin((frame + index * 40) / 60) * 14
        const y = (((random(`${seed}-y-${index}`) * height - frame * speed) % height) + height) % height
        return (
          <div
            key={index}
            style={{
              position: 'absolute',
              left: x,
              top: y,
              width: size,
              height: size,
              borderRadius: '50%',
              background: colors.textLight,
              opacity: 0.08 + random(`${seed}-alpha-${index}`) * 0.32,
              filter: size > 3.5 ? 'blur(1px)' : undefined,
            }}
          />
        )
      })}
      {children}
      <AbsoluteFill
        style={{
          backgroundImage: GRAIN,
          backgroundPosition: `${Math.floor(random(`grain-${frame}`) * 240)}px ${Math.floor(random(`grain-y-${frame}`) * 240)}px`,
          opacity: 0.07,
          mixBlendMode: 'overlay',
          pointerEvents: 'none',
        }}
      />
      <AbsoluteFill
        style={{ background: 'radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.65) 100%)', pointerEvents: 'none' }}
      />
    </AbsoluteFill>
  )
}
