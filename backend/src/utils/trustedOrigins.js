import { environmentConfig } from '../config/environmentConfig.js'

// True when a request may use the staff session as far as its Origin header is concerned (#169, #170).
// Browsers always send Origin on WebSocket upgrades and on cross-site writes, and a page cannot change it. No header
// means it is not such a browser request (a same-origin GET, a server, a test): the session check still applies.
// The chat widget runs in an iframe of the staff app's own origin, so its sockets pass too.
export function isTrustedOrigin(originHeader, trustedOrigins = environmentConfig.corsAllowedOrigins) {
  return originHeader === undefined || trustedOrigins.includes(originHeader)
}
