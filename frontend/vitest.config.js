import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Unit tests for hooks and helpers (#192, first step of #196). Run with `npm test`.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{js,jsx}'],
    restoreMocks: true,
    // The app's texts, in English (the browser language of the test environment).
    setupFiles: ['src/i18n/index.js', 'src/testing/setup.js'],
    // Longer than the wait in src/testing/setup.js, so a missing text is reported as that and not as a timeout.
    testTimeout: 15_000,
  },
})
