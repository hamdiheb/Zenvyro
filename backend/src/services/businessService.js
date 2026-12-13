import { pool } from '../db/databasePool.js'
import { ApplicationError } from '../utils/applicationError.js'
import { findBusinessProfile, updateBusinessName } from '../repositories/businessesRepository.js'

const BUSINESS_NOT_FOUND_MESSAGE = 'Business not found.'

// The public shape of the caller's business (#199). The widget key is public by design (it is in the embed code
// on the business's website), but only owners and admins reach this.
function toPublicBusiness(businessRow) {
  return { id: businessRow.id, name: businessRow.name, slug: businessRow.slug, widgetKey: businessRow.widget_key }
}

export async function getBusinessProfile({ businessId }) {
  const businessRow = await findBusinessProfile(pool, businessId)
  if (!businessRow) {
    throw new ApplicationError(404, BUSINESS_NOT_FOUND_MESSAGE)
  }
  return toPublicBusiness(businessRow)
}

export async function renameBusiness({ businessId, name }) {
  const businessRow = await updateBusinessName(pool, { businessId, name })
  if (!businessRow) {
    throw new ApplicationError(404, BUSINESS_NOT_FOUND_MESSAGE)
  }
  return toPublicBusiness(businessRow)
}
