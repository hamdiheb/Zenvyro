// Widget keys are "wk_" followed by 32 lowercase hex characters (see widgetKeys.js).
export const WIDGET_KEY_PATTERN = /^wk_[0-9a-f]{32}$/
const EMBED_ORIGIN_MAXIMUM_LENGTH = 300

// The website the widget page is embedded in (#202). Absent or null: the page was opened directly (or by an older
// widget build). Any text, even empty, means embedded; it is checked against the allowed list.
export function readEmbedOrigin(rawEmbedOrigin) {
  return typeof rawEmbedOrigin === 'string' ? rawEmbedOrigin.slice(0, EMBED_ORIGIN_MAXIMUM_LENGTH) : null
}
