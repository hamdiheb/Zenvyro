import { ValidationError } from '../shared/errors.js'
import { readQueryText } from '../utils/inputValidation.js'

const DEFAULT_DAYS = 30
const MAXIMUM_DAYS = 366
const DAY_MILLISECONDS = 24 * 60 * 60 * 1000
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function readDay(query, name) {
  const text = readQueryText(query, name)
  if (text === undefined || text === '') {
    return undefined
  }
  const date = text !== null && DATE_PATTERN.test(text) ? new Date(`${text}T00:00:00.000Z`) : new Date(Number.NaN)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
    throw new ValidationError(`${name} must be a date like 2027-03-15.`)
  }
  return date
}

// GET /api/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD. Both days are included, in UTC. Default: the last 30 days.
// The result carries from and until (the day after to), as UTC midnights.
export function validateAnalyticsQueryMiddleware(request, _response, nextFunction) {
  try {
    const today = new Date()
    const todayStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()))
    const lastDay = readDay(request.query, 'to') ?? todayStart
    const firstDay = readDay(request.query, 'from') ?? new Date(lastDay.getTime() - (DEFAULT_DAYS - 1) * DAY_MILLISECONDS)
    if (firstDay > lastDay) {
      throw new ValidationError('from must not be after to.')
    }
    const dayCount = Math.round((lastDay.getTime() - firstDay.getTime()) / DAY_MILLISECONDS) + 1
    if (dayCount > MAXIMUM_DAYS) {
      throw new ValidationError(`The range can be at most ${MAXIMUM_DAYS} days.`)
    }
    request.validatedQuery = { from: firstDay, until: new Date(lastDay.getTime() + DAY_MILLISECONDS) }
    nextFunction()
  } catch (error) {
    nextFunction(error)
  }
}
