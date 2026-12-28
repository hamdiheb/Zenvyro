import { requestJson } from './apiClient.js'

const ONBOARDING_PATH = '/api/onboarding'

// The setup checklist (#241), for all staff: { onboarding: { steps: { brandVoice, rule, article, widget, teammate },
// widget: { firstSeenAt, lastSeenAt, origin }, isDismissed } }.
export function getOnboarding() {
  return requestJson(ONBOARDING_PATH)
}

// Hides the checklist for the whole team, or shows it again. Owners and admins only (403 for agents).
export function setChecklistDismissed(isDismissed) {
  return requestJson(`${ONBOARDING_PATH}/dismissal`, { method: 'PUT', body: { isDismissed } })
}
