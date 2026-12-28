import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { deleteIdentitySecret, findIdentitySecret, saveIdentitySecret } from '../repositories/identitySecretsRepository.js'
import { findConversationVerifiedIdentity } from '../repositories/conversationsRepository.js'
import { recordAuditEvent } from './auditLogService.js'

const SECRET_PREFIX = 'zis_'
const SECRET_BYTES = 32

// The signature a website computes for one customer id: HMAC-SHA256 of the id with the business's secret, as hex.
// Exported so tests and the install page's code samples agree on the one definition.
export function signUserId({ secret, userId }) {
  return createHmac('sha256', secret).update(userId, 'utf8').digest('hex')
}

function isSignatureValid({ secret, userId, userHash }) {
  const expected = Buffer.from(signUserId({ secret, userId }), 'hex')
  const received = Buffer.from(userHash, 'hex')
  return received.length === expected.length && timingSafeEqual(received, expected)
}

// The customer id of a chat start when its signature is right, otherwise null. null is also the answer when the
// business has no secret, or the visitor sent no identity: all of these are just an unverified visitor (#217).
export async function readVerifiedUserId({ businessId, userId, userHash }) {
  if (!userId || !userHash) {
    return null
  }
  const secretRow = await findIdentitySecret(pool, { businessId })
  return secretRow && isSignatureValid({ secret: secretRow.secret, userId, userHash }) ? userId : null
}

// What the business sees: whether it is on, never the secret.
export async function getIdentityVerificationStatus({ businessId }) {
  const secretRow = await findIdentitySecret(pool, { businessId })
  return { isEnabled: Boolean(secretRow), createdAt: secretRow?.created_at ?? null, rotatedAt: secretRow?.rotated_at ?? null }
}

// Makes the secret, or replaces it (the old signatures stop working at once). The secret is returned here and nowhere else.
export async function createOrRotateIdentitySecret({ businessId, actorUserId }) {
  const secret = `${SECRET_PREFIX}${randomBytes(SECRET_BYTES).toString('base64url')}`
  const saved = await runInTransaction(async (client) => {
    const row = await saveIdentitySecret(client, { businessId, secret })
    await recordAuditEvent(client, {
      businessId,
      actorUserId,
      action: row.is_replacement ? 'widget.identity_secret_rotated' : 'widget.identity_secret_created',
      targetType: 'business',
      targetId: businessId,
    })
    return row
  })
  return { secret, createdAt: saved.created_at, rotatedAt: saved.rotated_at }
}

export async function removeIdentitySecret({ businessId, actorUserId }) {
  await runInTransaction(async (client) => {
    if (await deleteIdentitySecret(client, { businessId })) {
      await recordAuditEvent(client, {
        businessId,
        actorUserId,
        action: 'widget.identity_secret_removed',
        targetType: 'business',
        targetId: businessId,
      })
    }
  })
}

// The id of a conversation's customer in the business's own system, only when the website signed it. This is the
// one door to customer data (orders, account): an unverified conversation gets null, whatever the customer typed.
export async function readVerifiedCustomerId({ businessId, conversationId }) {
  const row = await findConversationVerifiedIdentity(pool, { businessId, conversationId })
  return row?.is_customer_verified ? row.external_id : null
}
