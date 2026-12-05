import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Prompt templates are versioned files in ./prompts. The version (for example "ruleReview.v1") is stored on every
// ai_runs row, so any verdict can be traced to the exact prompt that produced it. A prompt change is a new file.
export const RULE_REVIEW_PROMPT_VERSION = 'ruleReview.v1'

const promptsDirectory = join(import.meta.dirname, 'prompts')

export function loadPromptTemplate(promptVersion) {
  return readFileSync(join(promptsDirectory, `${promptVersion}.txt`), 'utf8')
}
