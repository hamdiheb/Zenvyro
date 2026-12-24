// Turns a browser's user agent into a short label for the sessions list (#206), such as "Firefox on Linux".
// Order matters: Edge and Opera also say Chrome, and Chrome also says Safari.
const BROWSERS = [
  ['Edge', /Edg(e|A|iOS)?\//],
  ['Opera', /OPR\/|Opera/],
  ['Firefox', /Firefox\/|FxiOS\//],
  ['Chrome', /Chrome\/|CriOS\//],
  ['Safari', /Safari\//],
]

const SYSTEMS = [
  ['iPhone', /iPhone/],
  ['iPad', /iPad/],
  ['Android', /Android/],
  ['Windows', /Windows/],
  ['macOS', /Mac OS X|Macintosh/],
  ['ChromeOS', /CrOS/],
  ['Linux', /Linux/],
]

function findLabel(candidates, userAgent) {
  return candidates.find(([, pattern]) => pattern.test(userAgent))?.[0] ?? ''
}

export function describeUserAgent(userAgent) {
  if (!userAgent) {
    return 'Unknown device'
  }
  const browser = findLabel(BROWSERS, userAgent)
  const system = findLabel(SYSTEMS, userAgent)
  if (browser && system) {
    return `${browser} on ${system}`
  }
  return browser || system || 'Unknown device'
}
