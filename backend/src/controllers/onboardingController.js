import { getOnboarding, setChecklistDismissed } from '../services/onboardingService.js'

export async function getOnboardingState(request, response) {
  response.status(200).json({ onboarding: await getOnboarding({ businessId: request.authenticatedUser.businessId }) })
}

export async function putChecklistDismissal(request, response) {
  const onboarding = await setChecklistDismissed({
    businessId: request.authenticatedUser.businessId,
    ...request.validatedBody,
  })
  response.status(200).json({ onboarding })
}
