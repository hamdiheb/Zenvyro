import {
  createLabelForBusiness,
  deleteLabelForBusiness,
  listLabelsForBusiness,
  updateLabelForBusiness,
} from '../services/labelsService.js'

export async function listLabels(request, response) {
  const labels = await listLabelsForBusiness({ businessId: request.authenticatedUser.businessId })
  response.status(200).json({ labels })
}

export async function createLabel(request, response) {
  const label = await createLabelForBusiness({
    businessId: request.authenticatedUser.businessId,
    name: request.validatedBody.name,
    colorHex: request.validatedBody.colorHex,
  })
  response.status(201).json({ label })
}

export async function updateLabel(request, response) {
  const label = await updateLabelForBusiness({
    businessId: request.authenticatedUser.businessId,
    labelId: request.params.labelId,
    changes: request.validatedBody,
  })
  response.status(200).json({ label })
}

export async function deleteLabel(request, response) {
  await deleteLabelForBusiness({ businessId: request.authenticatedUser.businessId, labelId: request.params.labelId })
  response.status(204).end()
}
