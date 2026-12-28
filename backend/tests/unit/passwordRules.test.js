import { describe, expect, it } from '@jest/globals'
import { findNewPasswordProblem, isCommonPassword, isPossiblePassword } from '../../src/utils/passwordRules.js'

describe('new passwords (#162)', () => {
  it('counts bytes, not characters, for the bcrypt limit of 72', () => {
    const letters = 'kq zv mw xj '.repeat(6)
    expect(letters).toHaveLength(72)
    expect(findNewPasswordProblem(letters)).toBeNull()
    expect(findNewPasswordProblem(`${letters}x`)).toMatch(/too long/)
    // 40 characters, 80 bytes.
    expect(findNewPasswordProblem('éàüñ çöêî '.repeat(5))).toMatch(/too long/)
    expect(findNewPasswordProblem('😀🎈🚲🌵'.repeat(5))).toMatch(/too long/)
  })

  it('refuses short passwords', () => {
    expect(findNewPasswordProblem('kq7zvmw')).toMatch(/at least 8/)
  })

  it.each([
    'password', 'Password1', 'P@ssw0rd2024!', 'passw0rd', 'contraseña1', 'Contrasenya!', 'qwerty123', 'iloveyou', 'Welcome1!', 'letmein99',
    '12345678', '87654321', 'aaaaaaaa', '12121212', '20242024', 'abc12345', '1q2w3e4r', 'Zenvyro2026',
  ])('refuses the common password %s', (password) => {
    expect(isCommonPassword(password)).toBe(true)
  })

  it.each(['correct-horse-battery', 'a-brand-new-password', 'secret garden wall', 'maria-8273645182', 'vX9#qLm2', 'tres gats verds', '48201937'])(
    'accepts %s',
    (password) => {
      expect(findNewPasswordProblem(password)).toBeNull()
    },
  )

  it('lets an older password through at sign-in, whatever its bytes', () => {
    expect(isPossiblePassword('é'.repeat(72))).toBe(true)
    expect(isPossiblePassword('password')).toBe(true)
    expect(isPossiblePassword('')).toBe(false)
    expect(isPossiblePassword('x'.repeat(73))).toBe(false)
  })
})
