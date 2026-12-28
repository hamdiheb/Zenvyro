import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from '@jest/globals'

// environmentConfig.js reads process.env once, when it is imported, so each case loads it in its own process.
const CONFIG_URL = new URL('../../src/config/environmentConfig.js', import.meta.url).href
const BACKEND_DIRECTORY = fileURLToPath(new URL('..', import.meta.url))
const PRINT_CONFIG_SCRIPT = `
  const { environmentConfig } = await import(${JSON.stringify(CONFIG_URL)})
  const { isCookieSecure, isJobWorkerInProcess, isRealtimeShared, aiConfig } = environmentConfig
  console.log('CONFIG' + JSON.stringify({ isCookieSecure, isJobWorkerInProcess, isRealtimeShared, modelsByTask: aiConfig.modelsByTask }))
`

// Every variable under test is always set ('' counts as unset), so the developer's own .env cannot change the result.
function loadConfig(variables) {
  const env = {
    ...process.env,
    NODE_OPTIONS: '',
    NODE_ENV: '',
    COOKIE_INSECURE: '',
    JOB_WORKER_IN_PROCESS: '',
    REALTIME_SHARED: '',
    CORS_ALLOWED_ORIGINS: 'https://app.example.com',
    // What production needs (#180).
    AI_PROVIDER: 'openrouter',
    OPENROUTER_API_KEY: 'test-key',
    OPENROUTER_MODEL: 'default/model',
    EMAIL_PROVIDER: '',
    ...variables,
  }
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ['--input-type=module', '-e', PRINT_CONFIG_SCRIPT],
      { cwd: BACKEND_DIRECTORY, env },
      (error, stdout, stderr) => {
        const configText = stdout.split('CONFIG')[1]
        resolve({ hasStarted: !error, config: configText ? JSON.parse(configText) : null, stderr })
      },
    )
  })
}

describe('environmentConfig security defaults (#151)', () => {
  it('marks the session cookie Secure whatever NODE_ENV is', async () => {
    const results = await Promise.all(['', 'development', 'production'].map((NODE_ENV) => loadConfig({ NODE_ENV })))

    expect(results.map((result) => result.config?.isCookieSecure)).toEqual([true, true, true])
  })

  it('allows an insecure cookie only when COOKIE_INSECURE is exactly true', async () => {
    const [insecure, other] = await Promise.all([
      loadConfig({ NODE_ENV: 'development', COOKIE_INSECURE: 'true' }),
      loadConfig({ NODE_ENV: 'development', COOKIE_INSECURE: 'false' }),
    ])

    expect(insecure.config.isCookieSecure).toBe(false)
    expect(other.config.isCookieSecure).toBe(true)
  })

  it('refuses to start in production with an origin that is not https', async () => {
    const result = await loadConfig({
      NODE_ENV: 'production',
      CORS_ALLOWED_ORIGINS: 'https://app.example.com,http://localhost:5173',
    })

    expect(result.hasStarted).toBe(false)
    expect(result.stderr).toContain('CORS_ALLOWED_ORIGINS must only list https:// origins')
    expect(result.stderr).toContain('http://localhost:5173')
  })

  it('refuses to start in production with COOKIE_INSECURE=true', async () => {
    const result = await loadConfig({ NODE_ENV: 'production', COOKIE_INSECURE: 'true' })

    expect(result.hasStarted).toBe(false)
    expect(result.stderr).toContain('COOKIE_INSECURE=true is for local HTTP only')
  })

  it('accepts a local http origin outside production', async () => {
    const result = await loadConfig({ NODE_ENV: 'development', CORS_ALLOWED_ORIGINS: 'http://localhost:5173' })

    expect(result.hasStarted).toBe(true)
  })

  it('runs the job worker in the API process unless told otherwise, whatever NODE_ENV is', async () => {
    const [unset, off] = await Promise.all([
      loadConfig({ NODE_ENV: 'production' }),
      loadConfig({ NODE_ENV: 'development', JOB_WORKER_IN_PROCESS: 'false' }),
    ])

    expect(unset.config.isJobWorkerInProcess).toBe(true)
    expect(off.config.isJobWorkerInProcess).toBe(false)
  })

  it('shares live events between processes when the worker is separate, or when asked to (#179)', async () => {
    const [single, separateWorker, severalApis] = await Promise.all([
      loadConfig({}),
      loadConfig({ JOB_WORKER_IN_PROCESS: 'false' }),
      loadConfig({ REALTIME_SHARED: 'true' }),
    ])
    expect(single.config.isRealtimeShared).toBe(false)
    expect(separateWorker.config.isRealtimeShared).toBe(true)
    expect(severalApis.config.isRealtimeShared).toBe(true)
  })
})

describe('AI models per task and tier (#214)', () => {
  it('uses the standard chain for a tier without its own models', async () => {
    const { config } = await loadConfig({
      OPENROUTER_MODEL: 'default/model',
      AI_MODELS_REPLY: 'reply/a, reply/b',
      AI_MODELS_REPLY_ECONOMY: '',
      AI_MODELS_REPLY_PREMIUM: 'reply/big',
      AI_MODELS_REVIEW: '',
      AI_MODELS_REVIEW_ECONOMY: 'review/small',
      AI_MODELS_REVIEW_PREMIUM: '',
    })
    expect(config.modelsByTask.reply).toEqual({
      economy: ['reply/a', 'reply/b'],
      standard: ['reply/a', 'reply/b'],
      premium: ['reply/big'],
    })
    expect(config.modelsByTask.review).toEqual({
      economy: ['review/small'],
      standard: ['default/model'],
      premium: ['default/model'],
    })
  })
})

describe('settings checked at startup (#180)', () => {
  it('lists every problem at once and does not start', async () => {
    const result = await loadConfig({ PORT: 'four', AI_PROVIDER: 'opnrouter', JOB_WORKER_IN_PROCESS: 'yes', EMAIL_PROVIDER: 'resend', RESEND_API_KEY: '' })
    expect(result.hasStarted).toBe(false)
    expect(result.stderr).toContain('PORT must be a whole number between 1 and 65535, got "four"')
    expect(result.stderr).toContain('AI_PROVIDER must be openrouter or mock, got "opnrouter"')
    expect(result.stderr).toContain('JOB_WORKER_IN_PROCESS must be true or false, got "yes"')
    expect(result.stderr).toContain('EMAIL_PROVIDER is resend but RESEND_API_KEY is empty')
  })

  it('refuses production with the mock, without a key or model, or without an origin', async () => {
    const [mock, unset, bare] = await Promise.all([
      loadConfig({ NODE_ENV: 'production', AI_PROVIDER: 'mock' }),
      loadConfig({ NODE_ENV: 'production', AI_PROVIDER: '' }),
      loadConfig({
        NODE_ENV: 'production', CORS_ALLOWED_ORIGINS: '', OPENROUTER_API_KEY: '', OPENROUTER_MODEL: '',
        AI_MODELS_REVIEW: 'review/a', AI_MODELS_REPLY: '', AI_MODELS_SUMMARY: '',
      }),
    ])
    for (const result of [mock, unset]) {
      expect(result.hasStarted).toBe(false)
      expect(result.stderr).toContain('AI_PROVIDER must be openrouter when NODE_ENV=production')
    }
    expect(bare.stderr).toContain('CORS_ALLOWED_ORIGINS must list the web app')
    expect(bare.stderr).toContain('OPENROUTER_API_KEY is empty')
    expect(bare.stderr).toContain('no model is set for REPLY, SUMMARY')
  })

  it('never prints a secret', async () => {
    const result = await loadConfig({ DATABASE_URL: 'mysql://user:hidden-value@db/x', INTEGRATION_ENCRYPTION_KEY: 'hidden-value' })
    expect(result.hasStarted).toBe(false)
    expect(result.stderr).toContain('DATABASE_URL must start with postgres://')
    expect(result.stderr).toContain('INTEGRATION_ENCRYPTION_KEY must be 32 bytes')
    expect(result.stderr).not.toContain('hidden-value')
  })
})
