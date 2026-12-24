// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// #156: which pages get which security headers in production. Vercel previews need a login, so CI cannot ask one;
// this reads the rules in vercel.json instead. Each source is a path or a path with one regular expression group.
const vercelConfig = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))

function findRules(path) {
  return vercelConfig.headers.filter((rule) => new RegExp(`^${rule.source}$`).test(path))
}

function readHeaders(path) {
  const rules = findRules(path)
  expect(rules, `${path} must match exactly one rule`).toHaveLength(1)
  return Object.fromEntries(rules[0].headers.map(({ key, value }) => [key, value]))
}

describe('security headers in vercel.json (#156)', () => {
  it.each(['/', '/sign-in', '/dashboard', '/dashboard/team', '/agent/conversations/1', '/widget/', '/widgets', '/zenvyro-widget.js'])(
    'no website can put %s in a frame',
    (path) => {
      const headers = readHeaders(path)
      expect(headers['Content-Security-Policy']).toMatch(/frame-ancestors 'none'$/)
      expect(headers['X-Frame-Options']).toBe('DENY')
    },
  )

  it('any website can embed the widget', () => {
    const headers = readHeaders('/widget')
    expect(headers['Content-Security-Policy']).toMatch(/frame-ancestors \*$/)
    expect(headers).not.toHaveProperty('X-Frame-Options')
  })

  it('never allows inline or evaluated scripts', () => {
    for (const rule of vercelConfig.headers) {
      const policy = rule.headers.find(({ key }) => key === 'Content-Security-Policy').value
      expect(policy).toContain("script-src 'self';")
      expect(policy).not.toMatch(/unsafe-/)
    }
  })

  it.each(['/api/authentication/me', '/mcp/key', '/socket.io'])('leaves %s to the API', (path) => {
    expect(findRules(path)).toHaveLength(0)
  })
})
