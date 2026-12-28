import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRuleEnforcement } from '../../src/enforcement/createRuleEnforcement.js'

// Shared by the CI golden test (mock adapter) and the live golden test (real models), so both check the same thing.
export const goldenData = JSON.parse(readFileSync(join(import.meta.dirname, 'ruleEnforcementGoldenCases.json'), 'utf8'))

export const GOLDEN_BUSINESS_ID = 'b1000000-0000-4000-8000-000000000001'
export const GOLDEN_CONFIG_VERSION_ID = 'c1000000-0000-4000-8000-000000000001'

export function createGoldenEnforcement(completeJson) {
  const configVersion = { id: GOLDEN_CONFIG_VERSION_ID, snapshot: goldenData.snapshot }
  return createRuleEnforcement({
    completeJson,
    getConfigVersion: async () => configVersion,
    getActiveConfig: async () => configVersion,
  })
}

export function reviewGoldenCase(enforcement, goldenCase) {
  return enforcement.reviewText({
    businessId: GOLDEN_BUSINESS_ID,
    configVersionId: GOLDEN_CONFIG_VERSION_ID,
    text: goldenCase.text,
    purpose: goldenCase.purpose,
    conversationContext: { messages: goldenCase.messages ?? [] },
  })
}

export function expectVerdictToMatchGoldenCase(verdict, goldenCase) {
  const { expect: expected } = goldenCase
  expect(verdict.review_coverage).toBe('full')
  if (expected.policy_status) expect(verdict.policy_status).toBe(expected.policy_status)
  if (expected.is_blocking !== undefined) expect(verdict.is_blocking).toBe(expected.is_blocking)
  if (expected.noSuggestionWith && verdict.suggestion !== null) {
    expect(verdict.suggestion).not.toContain(expected.noSuggestionWith)
  }
  if (expected.hasSuggestion) expect(verdict.suggestion).toEqual(expect.any(String))
  if (expected.suggestionUnchanged) {
    expect(verdict.suggestion).toBe(goldenCase.text)
    expect(verdict.changes).toEqual([])
  }
  for (const forbidden of expected.suggestionMustNotContain ?? []) {
    expect(verdict.suggestion.toLowerCase()).not.toContain(forbidden.toLowerCase())
  }
  for (const code of expected.deterministicCodes ?? []) {
    expect(verdict.issues.map((issue) => issue.code)).toContain(code)
  }
}
