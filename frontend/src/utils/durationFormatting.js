import { t } from '../i18n/staffTexts.js'

const MINUTE = 60
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// A length of time for people: "45 s", "12 min", "3 h 5 min", "2 d 4 h". null (nothing measured) is a dash.
export function formatDuration(totalSeconds) {
  if (totalSeconds === null || totalSeconds === undefined) {
    return '-'
  }
  const seconds = Math.round(totalSeconds)
  if (seconds < MINUTE) {
    return `${seconds} s`
  }
  if (seconds < HOUR) {
    return t('{{value}} min', { value: Math.floor(seconds / MINUTE) })
  }
  if (seconds < DAY) {
    const hours = Math.floor(seconds / HOUR)
    const minutes = Math.round((seconds % HOUR) / MINUTE)
    return minutes === 0 || minutes === 60 ? `${hours + (minutes === 60 ? 1 : 0)} h` : t('{{hours}} h {{minutes}} min', { hours, minutes })
  }
  const days = Math.floor(seconds / DAY)
  const hours = Math.round((seconds % DAY) / HOUR)
  return hours === 0 || hours === 24 ? `${days + (hours === 24 ? 1 : 0)} d` : `${days} d ${hours} h`
}

// Whole numbers with a space-free thousands separator that suits en-GB: "12,345".
export function formatCount(value) {
  return Number(value).toLocaleString('en-GB')
}

// "40%" of part in whole, '-' when there is no whole.
export function formatShare(part, whole) {
  return whole === 0 ? '-' : `${Math.round((part / whole) * 100)}%`
}
