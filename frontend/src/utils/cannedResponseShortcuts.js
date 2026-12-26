// The "/" menu of the reply composer (#222), as plain text functions.

// A slash at the start of the text or after a space, then the shortcut typed so far, up to the caret.
// "24/7", "15/03/2027" and web addresses do not match.
const SHORTCUT_BEFORE_CARET_PATTERN = /(?:^|\s)\/([^\s/]*)$/

// { start, query } of the shortcut being typed at the caret, or null.
export function findShortcutAtCaret(text, caretPosition) {
  const match = SHORTCUT_BEFORE_CARET_PATTERN.exec(text.slice(0, caretPosition))
  return match ? { start: caretPosition - match[1].length - 1, query: match[1] } : null
}

// Shortcuts that start with the query first, then those that contain it.
export function matchCannedResponses(cannedResponses, query) {
  const normalizedQuery = query.normalize('NFC').toLowerCase()
  const startsWithQuery = (item) => item.shortcutText.startsWith(normalizedQuery)
  const containsQuery = (item) => item.shortcutText.includes(normalizedQuery)
  return [
    ...cannedResponses.filter(startsWithQuery),
    ...cannedResponses.filter((item) => !startsWithQuery(item) && containsQuery(item)),
  ]
}

// Replaces the typed shortcut with the response, keeping the text around it.
export function insertCannedResponse(text, { start, caretPosition, body }) {
  return { text: text.slice(0, start) + body + text.slice(caretPosition), caretPosition: start + body.length }
}
