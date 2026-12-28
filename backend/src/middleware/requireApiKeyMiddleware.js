import { ForbiddenError, UnauthenticatedError } from '../shared/errors.js'
import { findApiKeyForSecret } from '../services/apiKeysService.js'
import { runForBusiness } from '../db/tenantContext.js'

const BEARER_KEY_PATTERN = /^Bearer\s+(\S+)$/

// Reads "Authorization: Bearer <key>" (#240) and sets request.apiKey: { id, businessId, scopes }. The staff cookie never
// opens the public API, and a key never opens the staff API.
export async function requireApiKeyMiddleware(request, response, nextFunction) {
  const key = BEARER_KEY_PATTERN.exec(request.get('Authorization') ?? '')?.[1]
  const apiKey = key ? await findApiKeyForSecret(key) : null
  if (!apiKey) {
    response.set('WWW-Authenticate', 'Bearer')
    return nextFunction(new UnauthenticatedError('Send a valid API key as "Authorization: Bearer <key>".'))
  }
  request.apiKey = apiKey
  return runForBusiness(apiKey.businessId, () => nextFunction())
}

export function requireScopeMiddleware(scope) {
  return function requireScope(request, _response, nextFunction) {
    return nextFunction(request.apiKey.scopes.includes(scope) ? undefined : new ForbiddenError(`This API key does not have the scope ${scope}.`))
  }
}
