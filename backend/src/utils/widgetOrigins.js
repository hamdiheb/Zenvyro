// Website origins for the widget's allowed list (#202), for example https://shop.example or http://localhost:3000.
export const ALLOWED_WIDGET_ORIGINS_MAXIMUM_COUNT = 20
const MAXIMUM_ORIGIN_TEXT_LENGTH = 300

// Returns the normalised origin (scheme, lowercase host, port only when not the default), or null when the text
// is not a plain http(s) origin. A trailing slash is accepted; a path, query, fragment or credentials are not.
export function normalizeWidgetOrigin(originText) {
  if (typeof originText !== 'string' || originText.length === 0 || originText.length > MAXIMUM_ORIGIN_TEXT_LENGTH) {
    return null
  }
  let parsedUrl
  try {
    parsedUrl = new URL(originText.trim())
  } catch {
    return null
  }
  const isHttp = parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:'
  const isBareOrigin =
    (parsedUrl.pathname === '/' || parsedUrl.pathname === '') &&
    !parsedUrl.search &&
    !parsedUrl.hash &&
    !parsedUrl.username &&
    !parsedUrl.password
  return isHttp && isBareOrigin && parsedUrl.hostname ? parsedUrl.origin : null
}

// Whether a widget embedded on embedOrigin may start a chat.
//   allowedOrigins  the business's list; empty means every website.
//   embedOrigin     the site the widget page reports it is embedded in: null when the widget page is opened
//                   directly (not in an iframe), '' when it is embedded but the site could not be read.
// This is a browser-side guard: a script calling the API directly can claim any origin. It stops other
// websites from embedding the widget, which is what the list is for.
export function isEmbedOriginAllowed({ allowedOrigins, embedOrigin }) {
  if (allowedOrigins.length === 0 || embedOrigin === null) {
    return true
  }
  const normalizedOrigin = normalizeWidgetOrigin(embedOrigin)
  return normalizedOrigin !== null && allowedOrigins.includes(normalizedOrigin)
}
