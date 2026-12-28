import { ForbiddenError } from '../shared/errors.js'
import { isTrustedOrigin } from '../utils/trustedOrigins.js'
import { environmentConfig } from '../config/environmentConfig.js'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

// Cross-site request forgery (#170): a write must come from the staff app itself. SameSite=Lax cookies already stop most
// of it; this keeps working if the cookie or the domains change. It relies on one rule: a GET never changes anything.
export function requireTrustedOriginMiddleware(request, _response, nextFunction) {
  if (SAFE_METHODS.has(request.method) || isTrustedOrigin(request.headers.origin, environmentConfig.corsAllowedOrigins)) {
    return nextFunction()
  }
  return nextFunction(new ForbiddenError('This request came from a website that is not allowed.'))
}
