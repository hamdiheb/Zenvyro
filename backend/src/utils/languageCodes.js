// Two-letter language codes (ISO 639-1), as the conversations, the articles and the AI use them (#219).

// The first language of an Accept-Language header ("es-ES,es;q=0.9,en;q=0.8" gives "es"), or null when there is none
// or it is not a two-letter language ("*", "x-klingon").
export function readPrimaryLanguage(acceptLanguageHeader) {
  if (typeof acceptLanguageHeader !== 'string') {
    return null
  }
  const firstTag = acceptLanguageHeader.split(',')[0]?.split(';')[0]?.trim().toLowerCase() ?? ''
  const match = /^([a-z]{2})(?:-[a-z0-9]+)*$/.exec(firstTag)
  return match ? match[1] : null
}

// A code the AI returned, when it is a two-letter lower case code, otherwise null. Anything else is dropped: the
// model's text must never reach a column or a message unchecked.
export function readLanguageCode(value) {
  return typeof value === 'string' && /^[a-z]{2}$/.test(value.trim().toLowerCase()) ? value.trim().toLowerCase() : null
}
