// Turns query-layer results into the plain English text the MCP tools return.

function formatDate(date) {
  const value = new Date(date)
  const day = String(value.getUTCDate()).padStart(2, '0')
  const month = String(value.getUTCMonth() + 1).padStart(2, '0')
  return `${day}/${month}/${value.getUTCFullYear()}`
}

function formatBusinessHeader(business, position) {
  const configVersion = business.configVersion === null ? 'none' : String(business.configVersion)
  return [
    `${position}. ${business.name}`,
    `   Slug: ${business.slug}`,
    `   Signed up: ${formatDate(business.signedUpAt)}`,
    `   Config version: ${configVersion}`,
    `   Enabled rules: ${business.enabledRuleCount}`,
  ].join('\n')
}

function formatRules(rules) {
  if (rules.length === 0) {
    return '   This business has no enabled rules.'
  }
  return rules
    .map((rule, index) => `   Rule ${index + 1} [${rule.severity}] ${rule.title}\n   ${rule.description}`)
    .join('\n\n')
}

function formatRefineNote(extraMatchCount) {
  return extraMatchCount > 0 ? `\n${extraMatchCount} more matched, refine your search.` : ''
}

export function formatNoBusinessFound(name) {
  return `No business found matching "${name.trim()}". Try a shorter or different part of the name.`
}

export function formatBusinessSearch({ businesses, extraMatchCount }) {
  const blocks = businesses.map((business, index) => formatBusinessHeader(business, index + 1))
  return `${blocks.join('\n\n')}\n${formatRefineNote(extraMatchCount)}`.trimEnd()
}

export function formatBusinessRules({ businesses, extraMatchCount }) {
  const blocks = businesses.map(
    (business, index) => `${formatBusinessHeader(business, index + 1)}\n\n${formatRules(business.rules)}`,
  )
  return `${blocks.join('\n\n---\n\n')}\n${formatRefineNote(extraMatchCount)}`.trimEnd()
}
