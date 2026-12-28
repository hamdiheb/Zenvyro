import { describe, expect, it } from '@jest/globals'
import { buildAuthenticatorUri, computeTimeBasedCode, encodeBase32, findMatchingTimeStep, generateTimeBasedSecret } from '../../src/utils/timeBasedCode.js'

// The published SHA-1 examples of RFC 6238, appendix B (last 6 of the 8 digits).
const RFC_SECRET = encodeBase32(Buffer.from('12345678901234567890'))

describe('authenticator codes (#162)', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('matches the RFC 6238 example at %i seconds', (seconds, code) => {
    expect(computeTimeBasedCode(RFC_SECRET, Math.floor(seconds / 30))).toBe(code)
    expect(findMatchingTimeStep(RFC_SECRET, code, seconds * 1000)).toBe(Math.floor(seconds / 30))
  })

  it('accepts one step of clock difference and no more', () => {
    const now = 1_234_567_890_000
    const step = Math.floor(now / 30_000)
    for (const drift of [-1, 0, 1]) {
      expect(findMatchingTimeStep(RFC_SECRET, computeTimeBasedCode(RFC_SECRET, step + drift), now)).toBe(step + drift)
    }
    for (const drift of [-2, 2]) {
      expect(findMatchingTimeStep(RFC_SECRET, computeTimeBasedCode(RFC_SECRET, step + drift), now)).toBeNull()
    }
    expect(findMatchingTimeStep(RFC_SECRET, 'abcdef', now)).toBeNull()
  })

  it('makes a 160-bit secret and a link that apps can read', () => {
    const secret = generateTimeBasedSecret()
    expect(secret).toMatch(/^[A-Z2-7]{32}$/)
    expect(buildAuthenticatorUri({ secret, accountName: 'a+b@shop.test' })).toBe(`otpauth://totp/Zenvyro:a%2Bb%40shop.test?secret=${secret}&issuer=Zenvyro`)
  })
})
