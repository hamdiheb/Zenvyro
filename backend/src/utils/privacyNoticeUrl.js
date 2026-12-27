// Match the CHECK on businesses.privacy_notice_url (#209).
export const PRIVACY_NOTICE_URL_MAXIMUM_LENGTH = 500

// Returns the normalised address, or null when the text is not a plain https address. Never another scheme: the widget
// shows it as a link, and a javascript: link would run on the visitor's page.
export function normalizePrivacyNoticeUrl(urlText) {
  let parsedUrl
  try {
    parsedUrl = new URL(urlText)
  } catch {
    return null
  }
  const isAccepted =
    parsedUrl.protocol === 'https:' &&
    !parsedUrl.username &&
    !parsedUrl.password &&
    parsedUrl.href.length <= PRIVACY_NOTICE_URL_MAXIMUM_LENGTH
  return isAccepted ? parsedUrl.href : null
}
