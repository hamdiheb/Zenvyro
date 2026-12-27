const USER_ID_MAXIMUM_LENGTH = 200
const USER_HASH_PATTERN = /^[0-9a-f]{64}$/i
const NAME_MAXIMUM_LENGTH = 120
const EMAIL_MAXIMUM_LENGTH = 254

// What the website passes to the widget for its signed-in customer (#217): { userId, userHash, name?, email? }.
// Returns that shape with only text values, or null when there is no usable identity (no id, no signature in the
// right form). Everything is checked again by the server; this only keeps junk out of the request.
export function readHostIdentity(value) {
  if (!value || typeof value !== 'object') {
    return null
  }
  const text = (field, maximum) => (typeof value[field] === 'string' ? value[field].trim().slice(0, maximum) : '')
  const userId = text('userId', USER_ID_MAXIMUM_LENGTH)
  const userHash = text('userHash', 64)
  if (!userId || !USER_HASH_PATTERN.test(userHash)) {
    return null
  }
  return { userId, userHash: userHash.toLowerCase(), name: text('name', NAME_MAXIMUM_LENGTH), email: text('email', EMAIL_MAXIMUM_LENGTH) }
}
