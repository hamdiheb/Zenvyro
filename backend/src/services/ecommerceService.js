import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { environmentConfig } from '../config/environmentConfig.js'
import { decryptSecret, encryptSecret } from '../utils/secretBox.js'
import { deleteIntegration, findAnyIntegration, saveIntegration } from '../repositories/integrationsRepository.js'
import { getEcommerceProvider } from '../integrations/ecommerce/providerRegistry.js'
import { EcommerceProviderError } from '../integrations/ecommerce/ecommerceProvider.js'
import { readVerifiedCustomerId } from './identityVerificationService.js'
import { recordAuditEvent } from './auditLogService.js'
import { findConversationForBusiness } from '../repositories/conversationsRepository.js'
import { NotFoundError, UnavailableError, ValidationError } from '../shared/errors.js'

// The shop connection (#218): the business connects its shop once, then staff and the AI read the orders of a customer
// the website verified (#217). An unverified chat never gets order data, whatever the customer typed.
const PROVIDER = 'shopify'
const AI_ORDER_LIMIT = 3
const STAFF_ORDER_LIMIT = 10

function readKey() {
  const key = environmentConfig.integrationEncryptionKey
  if (!key) {
    throw new UnavailableError('Connecting a shop is not switched on on this server.')
  }
  return key
}

function toStatus(row) {
  return row
    ? { isConnected: true, provider: row.provider, shopDomain: row.shop_domain, connectedAt: row.created_at, updatedAt: row.updated_at }
    : { isConnected: false, provider: null, shopDomain: null, connectedAt: null, updatedAt: null }
}

export async function getEcommerceStatus({ businessId }) {
  return { ...toStatus(await findAnyIntegration(pool, { businessId })), isAvailable: Boolean(environmentConfig.integrationEncryptionKey) }
}

export async function connectShop({ businessId, actorUserId, shopDomain, token }) {
  const key = readKey()
  const provider = getEcommerceProvider(PROVIDER)
  const cleanDomain = provider.normalizeShopDomain(shopDomain)
  if (!cleanDomain) {
    throw new ValidationError('The shop address must look like your-shop.myshopify.com.')
  }
  try {
    await provider.checkConnection({ shopDomain: cleanDomain, token })
  } catch (error) {
    if (error instanceof EcommerceProviderError) {
      const messages = {
        invalid_token: 'The shop refused this token. Check that it is the Admin API access token and that it can read orders.',
        not_found: 'No shop was found at this address.',
        rate_limited: 'The shop is busy. Try again in a minute.',
        unavailable: 'The shop did not answer. Try again in a minute.',
      }
      throw new ValidationError(messages[error.reason] ?? messages.unavailable)
    }
    throw error
  }
  await runInTransaction(async (client) => {
    const saved = await saveIntegration(client, { businessId, provider: PROVIDER, shopDomain: cleanDomain, encryptedToken: encryptSecret(token, key) })
    await recordAuditEvent(client, {
      businessId,
      actorUserId,
      action: saved.is_replacement ? 'integration.shop_updated' : 'integration.shop_connected',
      targetType: 'business',
      targetId: businessId,
      details: { provider: PROVIDER, shopDomain: cleanDomain },
    })
  })
  return getEcommerceStatus({ businessId })
}

export async function disconnectShop({ businessId, actorUserId }) {
  await runInTransaction(async (client) => {
    if (await deleteIntegration(client, { businessId, provider: PROVIDER })) {
      await recordAuditEvent(client, {
        businessId,
        actorUserId,
        action: 'integration.shop_disconnected',
        targetType: 'business',
        targetId: businessId,
        details: { provider: PROVIDER },
      })
    }
  })
}

// The orders of the customer of a conversation. { state, orders }: state is 'ok', 'not_connected', 'not_verified' or
// 'unavailable' (the shop did not answer). Never throws for a shop problem: the inbox shows the state instead.
export async function readConversationOrders({ businessId, conversationId, limit }) {
  const conversation = await findConversationForBusiness(pool, { businessId, conversationId })
  if (!conversation) {
    throw new NotFoundError('Conversation not found.')
  }
  const row = await findAnyIntegration(pool, { businessId })
  const key = environmentConfig.integrationEncryptionKey
  if (!row || !key) {
    return { state: 'not_connected', orders: [] }
  }
  const customerId = await readVerifiedCustomerId({ businessId, conversationId })
  if (!customerId) {
    return { state: 'not_verified', orders: [] }
  }
  try {
    const orders = await getEcommerceProvider(row.provider).listCustomerOrders({
      shopDomain: row.shop_domain,
      token: decryptSecret(row.encrypted_token, key),
      customerId,
      limit,
    })
    return { state: 'ok', orders, shopDomain: row.shop_domain }
  } catch (error) {
    if (error instanceof EcommerceProviderError) {
      return { state: 'unavailable', orders: [] }
    }
    throw error
  }
}

export const readStaffOrders = ({ businessId, conversationId }) => readConversationOrders({ businessId, conversationId, limit: STAFF_ORDER_LIMIT })

// What the AI may read: only the latest orders of a verified customer, as plain data. Empty on any problem.
export async function readOrdersForAi({ businessId, conversationId }) {
  try {
    const { state, orders } = await readConversationOrders({ businessId, conversationId, limit: AI_ORDER_LIMIT })
    return state === 'ok' ? orders : []
  } catch {
    return []
  }
}
