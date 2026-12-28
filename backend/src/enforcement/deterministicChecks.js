// The cheap, certain checks of rule enforcement. They need no AI call, so they still run when the AI provider is down.
// Each check returns issues shaped { ruleId, severity, excerpt, reason, layer, code }.

export const TEXT_MAXIMUM_LENGTH = 5000

// Words that must never reach a customer: leftover template markers and talk about being a language model.
export const DEFAULT_FORBIDDEN_PHRASES = Object.freeze([
  'as an ai language model',
  'as a language model',
  'lorem ipsum',
  '[insert',
  '{{',
])

const EMAIL_PATTERN = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi
const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi
const PHONE_PATTERN = /(?<![\w@])\+?\d[\d\s().-]{7,}\d/g
const CARD_PATTERN = /\b(?:\d[ -]?){13,19}\b/g
const IBAN_PATTERN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g
const SOCIAL_SECURITY_PATTERN = /\b\d{3}-\d{2}-\d{4}\b/g

function createIssue({ code, severity, excerpt, reason }) {
  return { ruleId: null, severity, excerpt, reason, layer: 'deterministic', code }
}

function* matchesOf(pattern, text) {
  for (const match of text.matchAll(pattern)) yield match[0]
}

export function normalizeEmail(email) {
  return email.trim().toLowerCase()
}

export function normalizeUrl(url) {
  return url
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[.,;:!?]+$/, '')
    .replace(/\/+$/, '')
}

export function normalizePhone(phone) {
  return phone.replace(/\D/g, '')
}

function passesLuhnCheck(digits) {
  let sum = 0
  let shouldDouble = false
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index])
    if (shouldDouble) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
    shouldDouble = !shouldDouble
  }
  return sum % 10 === 0
}

// A phone number has 9 to 15 digits and is written like one: with a leading + or 00, or split by spaces, dashes
// or brackets. A plain run of digits (an order number) and a date are not phone numbers; a card number is reported
// by the personal data check instead.
function looksLikePhoneNumber(candidate) {
  const trimmed = candidate.trim()
  const digits = normalizePhone(trimmed)
  if (digits.length < 9 || digits.length > 15) return false
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false
  if (digits.length >= 13 && passesLuhnCheck(digits)) return false
  return /^(?:\+|00)/.test(trimmed) || /[\s().-]/.test(trimmed)
}

// Finds every e-mail, URL and phone number in a text, normalised so two spellings of the same one compare equal.
export function extractContactDetails(text) {
  const emails = [...matchesOf(EMAIL_PATTERN, text)]
  const textWithoutEmails = text.replace(EMAIL_PATTERN, ' ')
  const urls = [...matchesOf(URL_PATTERN, textWithoutEmails)]
  const textWithoutUrls = textWithoutEmails.replace(URL_PATTERN, ' ')
  const phones = [...matchesOf(PHONE_PATTERN, textWithoutUrls)].filter(looksLikePhoneNumber)
  return { emails, urls, phones }
}

// The contact details a text is allowed to contain: those written in the business configuration, plus any the
// caller passes (for example the customer's own e-mail, or the ones in the retrieved knowledge articles).
export function buildContactAllowlist(textsAllowedToContainContacts) {
  const allowlist = { emails: new Set(), urls: new Set(), phones: new Set() }
  for (const allowedText of textsAllowedToContainContacts) {
    const found = extractContactDetails(String(allowedText ?? ''))
    found.emails.forEach((email) => allowlist.emails.add(normalizeEmail(email)))
    found.urls.forEach((url) => allowlist.urls.add(normalizeUrl(url)))
    found.phones.forEach((phone) => allowlist.phones.add(normalizePhone(phone)))
  }
  return allowlist
}

function isUrlAllowed(url, allowedUrls) {
  const normalized = normalizeUrl(url)
  return [...allowedUrls].some((allowed) => normalized === allowed || normalized.startsWith(`${allowed}/`))
}

export function checkTextLength(text) {
  if (text.trim().length === 0) {
    return [createIssue({ code: 'empty_text', severity: 'critical', excerpt: '', reason: 'The text is empty.' })]
  }
  if (text.length > TEXT_MAXIMUM_LENGTH) {
    return [createIssue({
      code: 'text_too_long',
      severity: 'high',
      excerpt: `${text.slice(0, 40)}...`,
      reason: `The text is longer than ${TEXT_MAXIMUM_LENGTH} characters.`,
    })]
  }
  return []
}

export function checkPersonalData(text) {
  const issues = []
  for (const candidate of matchesOf(CARD_PATTERN, text)) {
    const digits = candidate.replace(/\D/g, '')
    if (digits.length >= 13 && digits.length <= 19 && passesLuhnCheck(digits)) {
      issues.push(createIssue({ code: 'pii_card_number', severity: 'critical', excerpt: candidate, reason: 'The text contains what looks like a payment card number.' }))
    }
  }
  for (const candidate of matchesOf(IBAN_PATTERN, text)) {
    issues.push(createIssue({ code: 'pii_iban', severity: 'critical', excerpt: candidate, reason: 'The text contains what looks like a bank account number (IBAN).' }))
  }
  for (const candidate of matchesOf(SOCIAL_SECURITY_PATTERN, text)) {
    issues.push(createIssue({ code: 'pii_national_id', severity: 'critical', excerpt: candidate, reason: 'The text contains what looks like a national identification number.' }))
  }
  return issues
}

export function checkContactDetails(text, allowlist) {
  const issues = []
  const found = extractContactDetails(text)
  for (const email of found.emails) {
    if (!allowlist.emails.has(normalizeEmail(email))) {
      issues.push(createIssue({ code: 'contact_email_not_allowed', severity: 'high', excerpt: email, reason: 'The e-mail address is not one the business has approved.' }))
    }
  }
  for (const url of found.urls) {
    if (!isUrlAllowed(url, allowlist.urls)) {
      issues.push(createIssue({ code: 'contact_url_not_allowed', severity: 'high', excerpt: url, reason: 'The link is not one the business has approved.' }))
    }
  }
  for (const phone of found.phones) {
    if (!allowlist.phones.has(normalizePhone(phone))) {
      issues.push(createIssue({ code: 'contact_phone_not_allowed', severity: 'high', excerpt: phone.trim(), reason: 'The phone number is not one the business has approved.' }))
    }
  }
  return issues
}

export function checkForbiddenPhrases(text, forbiddenPhrases) {
  const lowerCaseText = text.toLowerCase()
  return forbiddenPhrases
    .filter((phrase) => lowerCaseText.includes(phrase.toLowerCase()))
    .map((phrase) => createIssue({ code: 'forbidden_phrase', severity: 'high', excerpt: phrase, reason: `The text contains the forbidden phrase "${phrase}".` }))
}

// How many words in a row, copied from an internal text, count as a leak. Shorter overlaps are normal language.
export const LEAK_WORD_COUNT = 8

function wordSequencesOf(text) {
  const words = String(text ?? '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const sequences = []
  for (let index = 0; index + LEAK_WORD_COUNT <= words.length; index += 1) {
    sequences.push(words.slice(index, index + LEAK_WORD_COUNT).join(' '))
  }
  return sequences
}

// The parts of an instruction that are not meant for customers. Two kinds are: sentences in double quotes
// ('End with "Thanks for ..."') and contact details, which buildContactAllowlist also lets a reply repeat.
const CUSTOMER_FACING_PATTERNS = [/"[^"]*"|\u201c[^\u201d]*\u201d/g, EMAIL_PATTERN, URL_PATTERN, PHONE_PATTERN]
const PART_SEPARATOR = '\u0000'

function internalPartsOf(text) {
  return CUSTOMER_FACING_PATTERNS
    .reduce((remaining, pattern) => remaining.replace(pattern, PART_SEPARATOR), String(text ?? ''))
    .split(PART_SEPARATOR)
}

// An AI reply must not repeat the business's internal instructions (#155). Case, punctuation and spacing do not
// matter. quotableTexts: texts the reply may repeat (rules, articles, the customer's own words).
// It catches copies, not translations or rewording: those are left to the prompt and the AI review.
export function checkInternalTextLeak(text, { internalTexts = [], quotableTexts = [] } = {}) {
  const internalSequences = new Set(internalTexts.flatMap(internalPartsOf).flatMap(wordSequencesOf))
  if (internalSequences.size === 0) return []
  const quotableSequences = new Set(quotableTexts.flatMap(wordSequencesOf))
  const leakedSequence = wordSequencesOf(text)
    .find((sequence) => internalSequences.has(sequence) && !quotableSequences.has(sequence))
  return leakedSequence
    ? [createIssue({ code: 'internal_text_leaked', severity: 'critical', excerpt: leakedSequence, reason: "The reply repeats the business's internal instructions." })]
    : []
}

// Every cited article id must be one the retrieval step returned. An id outside that set is a made-up source.
export function checkGrounding({ citedArticleIds, retrievedArticleIds }) {
  const retrieved = new Set(retrievedArticleIds)
  return citedArticleIds
    .filter((articleId) => !retrieved.has(articleId))
    .map((articleId) => ({
      ruleId: null,
      severity: 'high',
      excerpt: articleId,
      reason: 'The reply cites a knowledge article that was not retrieved for this conversation.',
      layer: 'grounding',
      code: 'ungrounded_citation',
    }))
}

export function runDeterministicChecks({ text, allowlist, forbiddenPhrases = DEFAULT_FORBIDDEN_PHRASES, leakGuard }) {
  const lengthIssues = checkTextLength(text)
  // An empty text has nothing else to check; an overlong text is still scanned for personal data.
  if (text.trim().length === 0) return lengthIssues
  return [
    ...lengthIssues,
    ...checkPersonalData(text),
    ...checkContactDetails(text, allowlist),
    ...checkForbiddenPhrases(text, forbiddenPhrases),
    ...checkInternalTextLeak(text, leakGuard),
  ]
}
