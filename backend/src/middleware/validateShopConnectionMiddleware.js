import { ValidationError } from '../shared/errors.js'

// PUT /api/business/integrations/ecommerce: { shopDomain, token }.
export function validateShopConnectionMiddleware(request, _response, nextFunction) {
  const { shopDomain, token } = request.body ?? {}
  if (typeof shopDomain !== 'string' || shopDomain.trim().length === 0 || shopDomain.length > 255) {
    return nextFunction(new ValidationError('Enter the shop address, for example your-shop.myshopify.com.'))
  }
  if (typeof token !== 'string' || token.trim().length < 10 || token.length > 300 || /\s/.test(token.trim())) {
    return nextFunction(new ValidationError('Enter the Admin API access token of the shop.'))
  }
  request.validatedBody = { shopDomain: shopDomain.trim(), token: token.trim() }
  return nextFunction()
}
