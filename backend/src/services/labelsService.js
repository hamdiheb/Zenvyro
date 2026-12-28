import { pool } from '../db/databasePool.js'
import { ConflictError, NotFoundError } from '../shared/errors.js'
import {
  deleteLabel,
  findLabelsForBusiness,
  insertLabel,
  updateLabel,
} from '../repositories/labelsRepository.js'
import { UNIQUE_VIOLATION_CODE } from '../db/databaseErrors.js'

const LABEL_NAME_TAKEN_MESSAGE = 'A label with this name already exists.'
const LABEL_NOT_FOUND_MESSAGE = 'Label not found.'
const LABELS_NAME_CONSTRAINT_NAME = 'labels_business_id_name_key'

function toPublicLabel(labelRow) {
  return { id: labelRow.id, name: labelRow.name, colorHex: labelRow.color_hex }
}

export async function listLabelsForBusiness({ businessId }) {
  const labelRows = await findLabelsForBusiness(pool, { businessId })
  return labelRows.map(toPublicLabel)
}

async function refuseTakenName(runWrite) {
  try {
    return await runWrite()
  } catch (error) {
    if (error.code === UNIQUE_VIOLATION_CODE && error.constraint === LABELS_NAME_CONSTRAINT_NAME) {
      throw new ConflictError(LABEL_NAME_TAKEN_MESSAGE)
    }
    throw error
  }
}

export async function createLabelForBusiness({ businessId, name, colorHex }) {
  return toPublicLabel(await refuseTakenName(() => insertLabel(pool, { businessId, name, colorHex })))
}

export async function updateLabelForBusiness({ businessId, labelId, changes }) {
  const labelRow = await refuseTakenName(() => updateLabel(pool, { businessId, labelId, changes }))
  if (!labelRow) {
    throw new NotFoundError(LABEL_NOT_FOUND_MESSAGE)
  }
  return toPublicLabel(labelRow)
}

export async function deleteLabelForBusiness({ businessId, labelId }) {
  if (!(await deleteLabel(pool, { businessId, labelId }))) {
    throw new NotFoundError(LABEL_NOT_FOUND_MESSAGE)
  }
}
