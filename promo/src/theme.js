import { loadFont as loadInter } from '@remotion/google-fonts/Inter'
import { loadFont as loadPlayfair } from '@remotion/google-fonts/PlayfairDisplay'

export const VIDEO = { fps: 30, width: 1920, height: 1080 }

// Colours from frontend/src/styles (the app's own design tokens), plus a dark stage.
export const colors = {
  night: '#0b0c14',
  nightRaised: '#171930',
  ink: '#1b1d29',
  primary: '#5b5bf6',
  aiStart: '#6366f1',
  aiEnd: '#a78bfa',
  danger: '#ef4444',
  success: '#22c55e',
  paper: '#f4efe4',
  paperInk: '#1d1b16',
  textLight: '#e7e8f0',
  textMuted: '#9a9db0',
}

export const { fontFamily: sansFont } = loadInter('normal', {
  weights: ['400', '500', '600', '700', '800'],
  subsets: ['latin'],
})

export const { fontFamily: serifFont } = loadPlayfair('normal', {
  weights: ['700', '800'],
  subsets: ['latin'],
})

export const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
