import { getIntlLocale, i18n } from '../i18n/index.js'

// The one place that formats dates and times (#220). Numbers always run DD/MM/YYYY and 24 hours, in every language.
// Only the names of days and months (and the words "today", "ago") follow the language of the app.
const NUMERIC_LOCALE = 'en-GB'
const MINUTE_MILLISECONDS = 60_000
const HOUR_MILLISECONDS = 60 * MINUTE_MILLISECONDS
const DAY_MILLISECONDS = 24 * HOUR_MILLISECONDS

export function formatRelativeTime(timestamp, currentTime = Date.now()) {
  const elapsedMilliseconds = currentTime - new Date(timestamp).getTime()
  if (elapsedMilliseconds < MINUTE_MILLISECONDS) {
    return i18n.t('time.now')
  }
  if (elapsedMilliseconds < HOUR_MILLISECONDS) {
    return i18n.t('time.minutesAgo', { count: Math.floor(elapsedMilliseconds / MINUTE_MILLISECONDS) })
  }
  if (elapsedMilliseconds < DAY_MILLISECONDS) {
    return i18n.t('time.hoursAgo', { count: Math.floor(elapsedMilliseconds / HOUR_MILLISECONDS) })
  }
  if (elapsedMilliseconds < 7 * DAY_MILLISECONDS) {
    return new Date(timestamp).toLocaleDateString(getIntlLocale(), { weekday: 'short' })
  }
  return formatEuropeanDate(timestamp)
}

export function formatFullDateTime(timestamp) {
  return formatEuropeanDateTime(timestamp)
}

// 24-hour time: "14:05".
export function formatMessageTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString(NUMERIC_LOCALE, { hour: '2-digit', minute: '2-digit', hour12: false })
}

// European date: "15/03/2027".
export function formatEuropeanDate(timestamp) {
  return new Date(timestamp).toLocaleDateString(NUMERIC_LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' })
}

// European date and 24-hour time: "15/03/2027 14:05".
export function formatEuropeanDateTime(timestamp) {
  const date = new Date(timestamp)
  const dateText = date.toLocaleDateString(NUMERIC_LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' })
  return `${dateText} ${formatMessageTime(timestamp)}`
}

// "14:05" for today, "15/03/2027 14:05" for another day.
export function formatActivityTime(timestamp, currentTime = Date.now()) {
  return readDayKey(timestamp) === readDayKey(currentTime) ? formatMessageTime(timestamp) : formatEuropeanDateTime(timestamp)
}

// "Today", "Yesterday", or "Monday, 5 February" for the day separators.
export function formatDayLabel(timestamp, currentTime = Date.now()) {
  const messageDate = new Date(timestamp)
  const todayStart = new Date(currentTime)
  todayStart.setHours(0, 0, 0, 0)
  const messageDayStart = new Date(messageDate)
  messageDayStart.setHours(0, 0, 0, 0)
  const dayDifference = Math.round((todayStart.getTime() - messageDayStart.getTime()) / DAY_MILLISECONDS)
  if (dayDifference === 0) {
    return i18n.t('time.today')
  }
  if (dayDifference === 1) {
    return i18n.t('time.yesterday')
  }
  return messageDate.toLocaleDateString(getIntlLocale(), { weekday: 'long', day: 'numeric', month: 'long' })
}

export function readDayKey(timestamp) {
  const messageDate = new Date(timestamp)
  return `${messageDate.getFullYear()}-${messageDate.getMonth()}-${messageDate.getDate()}`
}

// Splits a chronological message list into [{ dayKey, dayLabel, messages }] groups.
export function groupMessagesByDay(messages) {
  const dayGroups = []
  messages.forEach((message) => {
    const dayKey = readDayKey(message.createdAt)
    const lastGroup = dayGroups[dayGroups.length - 1]
    if (lastGroup && lastGroup.dayKey === dayKey) {
      lastGroup.messages.push(message)
    } else {
      dayGroups.push({ dayKey, dayLabel: formatDayLabel(message.createdAt), messages: [message] })
    }
  })
  return dayGroups
}

export function readGreeting(currentTime = new Date()) {
  const currentHour = currentTime.getHours()
  if (currentHour < 12) {
    return i18n.t('time.goodMorning')
  }
  if (currentHour < 18) {
    return i18n.t('time.goodAfternoon')
  }
  return i18n.t('time.goodEvening')
}
