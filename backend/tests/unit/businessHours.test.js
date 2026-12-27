import { isValidTimeZone, isWithinBusinessHours, normalizeBusinessHours } from '../../src/utils/businessHours.js'

const WEEK = { monday: { open: '09:00', close: '18:00' }, saturday: { open: '10:00', close: '14:00' } }

describe('business hours (#208)', () => {
  it('is always open without hours', () => {
    expect(isWithinBusinessHours(null, 'Europe/Madrid')).toBe(true)
  })

  it('reads the time in the time zone of the business, not the server', () => {
    const hours = normalizeBusinessHours(WEEK)
    // Monday 05/04/2027 16:30 UTC is 18:30 in Madrid (summer time, UTC+2): closed. 15:30 UTC is 17:30: open.
    expect(isWithinBusinessHours(hours, 'Europe/Madrid', new Date('2027-04-05T16:30:00Z'))).toBe(false)
    expect(isWithinBusinessHours(hours, 'Europe/Madrid', new Date('2027-04-05T15:30:00Z'))).toBe(true)
    expect(isWithinBusinessHours(hours, 'UTC', new Date('2027-04-05T16:30:00Z'))).toBe(true)
  })

  it('is open from the opening time until, not including, the closing time, and closed on days without hours', () => {
    const hours = normalizeBusinessHours(WEEK)
    expect(isWithinBusinessHours(hours, 'UTC', new Date('2027-04-05T09:00:00Z'))).toBe(true)
    expect(isWithinBusinessHours(hours, 'UTC', new Date('2027-04-05T18:00:00Z'))).toBe(false)
    expect(isWithinBusinessHours(hours, 'UTC', new Date('2027-04-06T12:00:00Z'))).toBe(false)
    expect(isWithinBusinessHours(hours, 'UTC', new Date('2027-04-10T11:00:00Z'))).toBe(true)
  })

  it('refuses hours that make no sense', () => {
    for (const hours of [
      [], 'always', { monday: { open: '18:00', close: '09:00' } }, { monday: { open: '9:00', close: '18:00' } },
      { monday: { open: '09:00', close: '24:00' } }, { someday: null }, { monday: 'open' },
    ]) {
      expect(normalizeBusinessHours(hours)).toBeNull()
    }
    expect(normalizeBusinessHours({})).toEqual(expect.objectContaining({ monday: null, sunday: null }))
  })

  it('knows time zone names', () => {
    expect(isValidTimeZone('Europe/Madrid')).toBe(true)
    expect(isValidTimeZone('Mars/Olympus')).toBe(false)
  })
})
