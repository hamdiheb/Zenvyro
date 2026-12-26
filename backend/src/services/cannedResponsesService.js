import { pool } from '../db/databasePool.js'
import { ApplicationError } from '../utils/applicationError.js'
import {
  deleteCannedResponse,
  findCannedResponsesForBusiness,
  insertCannedResponse,
  updateCannedResponse,
} from '../repositories/cannedResponsesRepository.js'

const NOT_FOUND_MESSAGE = 'Canned response not found.'
const SHORTCUT_TAKEN_MESSAGE = 'A canned response with this shortcut already exists.'
const UNIQUE_VIOLATION_CODE = '23505'
const SHORTCUT_CONSTRAINT_NAME = 'canned_responses_business_id_shortcut_text_key'

function toPublicCannedResponse(row) {
  return {
    id: row.id,
    shortcutText: row.shortcut_text,
    body: row.body,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function refuseTakenShortcut(runWrite) {
  try {
    return await runWrite()
  } catch (error) {
    if (error.code === UNIQUE_VIOLATION_CODE && error.constraint === SHORTCUT_CONSTRAINT_NAME) {
      throw new ApplicationError(409, SHORTCUT_TAKEN_MESSAGE)
    }
    throw error
  }
}

export async function listCannedResponsesForBusiness({ businessId }) {
  const rows = await findCannedResponsesForBusiness(pool, { businessId })
  return rows.map(toPublicCannedResponse)
}

export async function createCannedResponseForBusiness({ businessId, shortcutText, body }) {
  const row = await refuseTakenShortcut(() => insertCannedResponse(pool, { businessId, shortcutText, body }))
  return toPublicCannedResponse(row)
}

export async function updateCannedResponseForBusiness({ businessId, cannedResponseId, changes }) {
  const row = await refuseTakenShortcut(() => updateCannedResponse(pool, { businessId, cannedResponseId, changes }))
  if (!row) {
    throw new ApplicationError(404, NOT_FOUND_MESSAGE)
  }
  return toPublicCannedResponse(row)
}

export async function deleteCannedResponseForBusiness({ businessId, cannedResponseId }) {
  const isDeleted = await deleteCannedResponse(pool, { businessId, cannedResponseId })
  if (!isDeleted) {
    throw new ApplicationError(404, NOT_FOUND_MESSAGE)
  }
}
