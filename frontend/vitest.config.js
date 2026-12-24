import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Unit tests for hooks and helpers (#192, first step of #196). Run with `npm test`.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{js,jsx}'],
    restoreMocks: true,
  },
})
