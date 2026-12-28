import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Every prompt is a versioned file in ./prompts. The version (for example "ruleReview.v1") is stored on each ai_runs
// row, so an answer can be traced to the exact prompt that produced it. A prompt change is a new file and a new
// version here; old files stay.

export const RULE_REVIEW_PROMPT_VERSION = 'ruleReview.v1'
// Autopilot replies:
// v2: the business rules are a source of answers (cited by id), not only limits on the reply.
// v3 (#219): the reply is in the language of the customer's latest message, and the model names that language.
// v4 (#218): a verified customer's latest shop orders may be given as data, and may be used to answer about them.
// v5 (#236): the model says when the customer wants a refund or a cancellation carried out, so that a person can decide.
export const AUTOPILOT_REPLY_PROMPT_VERSION = 'autopilotReply.v5'
export const HANDOFF_SUMMARY_PROMPT_VERSION = 'handoffSummary.v1'

const promptsDirectory = join(import.meta.dirname, 'prompts')
const promptsByVersion = new Map()

export function loadPrompt(promptVersion) {
  if (!promptsByVersion.has(promptVersion)) {
    promptsByVersion.set(promptVersion, readFileSync(join(promptsDirectory, `${promptVersion}.txt`), 'utf8'))
  }
  return promptsByVersion.get(promptVersion)
}
