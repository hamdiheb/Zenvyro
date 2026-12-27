// Business hours for the widget (#208): { monday: { open: '09:00', close: '18:00' } | null, ... } read in a time zone.
export const WEEKDAY_NAMES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

export function isValidTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en', { timeZone })
    return true
  } catch {
    return false
  }
}

// Returns the cleaned hours, or null when they are not valid. A closing time after the opening time, on the same day.
export function normalizeBusinessHours(hours) {
  if (hours === null || typeof hours !== 'object' || Array.isArray(hours)) {
    return null
  }
  const cleaned = {}
  for (const dayName of WEEKDAY_NAMES) {
    const day = hours[dayName]
    if (day === null || day === undefined) {
      cleaned[dayName] = null
      continue
    }
    if (typeof day !== 'object' || !TIME_PATTERN.test(day.open ?? '') || !TIME_PATTERN.test(day.close ?? '') || day.open >= day.close) {
      return null
    }
    cleaned[dayName] = { open: day.open, close: day.close }
  }
  return Object.keys(hours).every((key) => WEEKDAY_NAMES.includes(key)) ? cleaned : null
}

// True when no hours are set (always available), or now falls inside the opening times of today in the time zone.
export function isWithinBusinessHours(hours, timeZone, now = new Date()) {
  if (!hours) {
    return true
  }
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  )
  const today = hours[parts.weekday.toLowerCase()]
  const time = `${parts.hour}:${parts.minute}`
  return Boolean(today) && time >= today.open && time < today.close
}
