import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isHoldingMessageText } from './escalationPolicy.js'

// Builds the messages of one autopilot generation call (#44, #45). Sections in precedence order:
//   1. platform policy (the versioned prompt file): the business cannot override it
//   2. business configuration (brand voice, instructions, enabled rules) from the active config snapshot
//   3. retrieved knowledge of this business only, as data
//   4. conversation history, newest last, trimmed to a budget, customer text marked as data
// Internal notes are never part of the history: they live in another table and are not read here.

// v2: the business rules are a source of answers (cited by id), not only limits on the reply.
// v3 (#219): the reply is in the language of the customer's latest message, and the model names that language.
// v4 (#218): a verified customer's latest shop orders may be given as data, and may be used to answer about them.
// v5 (#236): the model says when the customer wants a refund or a cancellation carried out, so that a person can decide.
export const AUTOPILOT_REPLY_PROMPT_VERSION = 'autopilotReply.v5'

const HISTORY_MESSAGE_LIMIT = 12
const HISTORY_MESSAGE_MAXIMUM_LENGTH = 1_000
// A rough character budget for the history (about 1 500 tokens). The newest messages are kept.
const HISTORY_CHARACTER_BUDGET = 6_000
const SENDER_TYPE_TO_ROLE = { customer: 'customer', 'ai': 'assistant', agent: 'agent' }

const promptsDirectory = join(import.meta.dirname, 'prompts')
const promptTemplatesByVersion = new Map()

export function loadAutopilotPrompt(promptVersion = AUTOPILOT_REPLY_PROMPT_VERSION) {
  if (!promptTemplatesByVersion.has(promptVersion)) {
    promptTemplatesByVersion.set(promptVersion, readFileSync(join(promptsDirectory, `${promptVersion}.txt`), 'utf8'))
  }
  return promptTemplatesByVersion.get(promptVersion)
}

// The AI's fixed hand-over text says nothing about the customer's question. Kept in the history, it shows the
// model a past hand-over and pushes it to hand over again, so it is left out.
function isHoldingMessage(messageRow) {
  return messageRow.sender_type === 'ai' && isHoldingMessageText(messageRow.body)
}

// The newest messages that fit the budget, oldest first. System messages and holding messages are left out.
export function trimConversationHistory(messageRows) {
  const keptMessages = []
  let usedCharacters = 0
  const historyRows = messageRows.filter((messageRow) => !isHoldingMessage(messageRow))
  for (const messageRow of [...historyRows].reverse().slice(0, HISTORY_MESSAGE_LIMIT)) {
    const role = SENDER_TYPE_TO_ROLE[messageRow.sender_type]
    if (!role) continue
    const content = String(messageRow.body ?? '').slice(0, HISTORY_MESSAGE_MAXIMUM_LENGTH)
    if (keptMessages.length > 0 && usedCharacters + content.length > HISTORY_CHARACTER_BUDGET) break
    usedCharacters += content.length
    keptMessages.push({ role, content })
  }
  return keptMessages.reverse()
}

export function buildReplyPromptMessages({ businessName, configSnapshot, articles, messageRows, promptVersion, customerOrders = [] }) {
  const { settings, rules } = configSnapshot
  const enabledRules = rules
    .filter((rule) => rule.isEnabled)
    .map(({ id, title, description, severity }) => ({ id, title, description, severity }))

  const input = {
    business: {
      name: businessName,
      brandVoiceGuidelines: settings.brandVoiceGuidelines ?? '',
      aiInstructions: settings.aiInstructions ?? '',
      rules: enabledRules,
    },
    knowledge: articles.map(({ id, title, body }) => ({ id, title, body })),
    conversation: trimConversationHistory(messageRows),
    ...(customerOrders.length > 0 ? { customerOrders } : {}),
  }

  return [
    { role: 'system', content: loadAutopilotPrompt(promptVersion) },
    { role: 'user', content: JSON.stringify(input) },
  ]
}
