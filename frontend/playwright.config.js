import { defineConfig, devices } from '@playwright/test'

// End-to-end tests (#196): a real browser, the real API with the mock AI, and an empty database of their own.
//   E2E_DATABASE_URL   an existing, empty database, given by its owner. The migrations run first. See README.md.
const databaseUrl = process.env.E2E_DATABASE_URL
if (!databaseUrl) {
  throw new Error('Set E2E_DATABASE_URL to an empty database for the end-to-end tests (see README.md, "End-to-end tests").')
}
const API_ORIGIN = 'http://localhost:4170'
const APP_ORIGIN = 'http://localhost:5170'

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: APP_ORIGIN,
    channel: process.env.E2E_BROWSER_CHANNEL || undefined,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'node src/db/migrate.js && node src/server.js',
      cwd: '../backend',
      url: `${API_ORIGIN}/health/ready`,
      timeout: 60_000,
      env: {
        MIGRATION_DATABASE_URL: databaseUrl,
        DATABASE_URL: databaseUrl,
        PORT: '4170',
        NODE_ENV: 'development',
        CORS_ALLOWED_ORIGINS: APP_ORIGIN,
        STAFF_APP_BASE_URL: APP_ORIGIN,
        COOKIE_INSECURE: 'true',
        AI_PROVIDER: 'mock',
        JOB_WORKER_IN_PROCESS: 'true',
        TRUST_PROXY_HOP_COUNT: '0',
        // Set, so a developer's own .env cannot send real emails or lookups from a test.
        EMAIL_PROVIDER: '',
        RESEND_API_KEY: '',
      },
    },
    {
      command: 'npx vite --port 5170 --strictPort',
      url: APP_ORIGIN,
      env: { VITE_BACKEND_ORIGIN: API_ORIGIN },
    },
  ],
})
