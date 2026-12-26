const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

// A day from a date field (2027-03-15) or the address bar, '' when it is not one.
export function readDay(dayText) {
  return DAY_PATTERN.test(dayText ?? '') && !Number.isNaN(new Date(`${dayText}T00:00:00`).getTime()) ? dayText : ''
}

// Midnight at the start of the day, daysLater days on, in the person's own time zone, as UTC text for the API.
export function startOfDay(day, daysLater = 0) {
  if (!day) {
    return ''
  }
  const start = new Date(`${day}T00:00:00`)
  start.setDate(start.getDate() + daysLater)
  return start.toISOString()
}
