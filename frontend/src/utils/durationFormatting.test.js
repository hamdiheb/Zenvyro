import { describe, expect, it } from 'vitest'
import { formatCount, formatDuration, formatShare } from './durationFormatting.js'
import { readPresetRange } from './dayBounds.js'

describe('formatDuration', () => {
  it.each([
    [null, '-'],
    [0, '0 s'],
    [44.4, '44 s'],
    [60, '1 min'],
    [89, '1 min'],
    [3599, '59 min'],
    [3600, '1 h'],
    [3 * 3600 + 5 * 60, '3 h 5 min'],
    [86400, '1 d'],
    [2 * 86400 + 4 * 3600, '2 d 4 h'],
  ])('writes %s as %s', (seconds, text) => {
    expect(formatDuration(seconds)).toBe(text)
  })
})

describe('numbers', () => {
  it('groups thousands and gives shares', () => {
    expect(formatCount(12345)).toBe('12,345')
    expect(formatShare(2, 3)).toBe('67%')
    expect(formatShare(0, 0)).toBe('-')
  })
  it('reads the last N days including today', () => {
    expect(readPresetRange(7, new Date(2027, 2, 15))).toEqual({ from: '2027-03-09', to: '2027-03-15' })
    expect(readPresetRange(30, new Date(2027, 2, 15)).from).toBe('2027-02-14')
  })
})
