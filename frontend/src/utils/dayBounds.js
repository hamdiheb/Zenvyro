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

const pad = (number) => String(number).padStart(2, '0')
const dayText = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

// The last `days` days including today, as { from, to } day texts.
export function readPresetRange(days, today = new Date()) {
  const first = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1))
  return { from: dayText(first), to: dayText(today) }
}
