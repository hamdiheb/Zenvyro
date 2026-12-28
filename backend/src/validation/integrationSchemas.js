import { z } from 'zod'
import { API_KEY_NAME_MAXIMUM_LENGTH, API_KEY_SCOPES, WEBHOOK_EVENTS, WEBHOOK_URL_MAXIMUM_LENGTH } from '../utils/integrationValues.js'
import { atLeastOneOf, requiredText, trimmedText, trueOrFalse } from './fields.js'

// A list with at least one of the allowed values, each once and in the order of allowedValues.
function choices(fieldName, allowedValues) {
  const error = `${fieldName} must be a list with one or more of: ${allowedValues.join(', ')}.`
  return z
    .array(z.enum(allowedValues, { error }), { error })
    .min(1, { error })
    .transform((values) => allowedValues.filter((allowedValue) => values.includes(allowedValue)))
}

const url = trimmedText.refine((value) => value.length > 0 && value.length <= WEBHOOK_URL_MAXIMUM_LENGTH, {
  error: `url is required and must be at most ${WEBHOOK_URL_MAXIMUM_LENGTH} characters.`,
})
const events = choices('events', WEBHOOK_EVENTS)

export const createApiKeyBody = z.object({
  name: requiredText('name', API_KEY_NAME_MAXIMUM_LENGTH),
  scopes: choices('scopes', API_KEY_SCOPES),
})
export const createWebhookBody = z.object({ url, events })
export const updateWebhookBody = atLeastOneOf(
  { isEnabled: trueOrFalse('isEnabled must be true or false.'), url, events },
  'Send url, events or isEnabled.',
)

const SHOP_ERROR = 'Enter the shop address, for example your-shop.myshopify.com.'
const TOKEN_ERROR = 'Enter the Admin API access token of the shop.'
// PUT /api/business/integrations/ecommerce.
export const shopConnectionBody = z.object({
  shopDomain: z.string({ error: SHOP_ERROR }).max(255, { error: SHOP_ERROR }).trim().min(1, { error: SHOP_ERROR }),
  token: z.string({ error: TOKEN_ERROR }).max(300, { error: TOKEN_ERROR }).trim().regex(/^\S{10,}$/, { error: TOKEN_ERROR }),
})
