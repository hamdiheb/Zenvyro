// A small JSON Schema checker for model output. It supports the subset the prompts use:
// type (string, number, integer, boolean, null, object, array), enum, properties, required,
// additionalProperties: false, items, minimum, maximum, minLength, maxLength.
// Returns a list of readable problems; an empty list means the value is valid.

function describeType(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function matchesType(value, type) {
  if (type === 'integer') return Number.isInteger(value)
  return describeType(value) === type
}

export function findJsonSchemaProblems(value, schema, path = '$') {
  const problems = []
  if (!schema || typeof schema !== 'object') return problems

  if (schema.type) {
    const allowedTypes = Array.isArray(schema.type) ? schema.type : [schema.type]
    if (!allowedTypes.some((type) => matchesType(value, type))) {
      problems.push(`${path} must be ${allowedTypes.join(' or ')} but is ${describeType(value)}`)
      return problems
    }
  }
  if (schema.enum && !schema.enum.includes(value)) {
    problems.push(`${path} must be one of ${schema.enum.map((option) => JSON.stringify(option)).join(', ')}`)
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) problems.push(`${path} must be at least ${schema.minimum}`)
    if (schema.maximum !== undefined && value > schema.maximum) problems.push(`${path} must be at most ${schema.maximum}`)
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) problems.push(`${path} is too short`)
    if (schema.maxLength !== undefined && value.length > schema.maxLength) problems.push(`${path} is too long`)
  }
  if (Array.isArray(value) && schema.items) {
    value.forEach((item, index) => problems.push(...findJsonSchemaProblems(item, schema.items, `${path}[${index}]`)))
  }
  if (describeType(value) === 'object') {
    const properties = schema.properties ?? {}
    for (const requiredName of schema.required ?? []) {
      if (!(requiredName in value)) problems.push(`${path}.${requiredName} is required`)
    }
    for (const [name, propertyValue] of Object.entries(value)) {
      if (properties[name]) {
        problems.push(...findJsonSchemaProblems(propertyValue, properties[name], `${path}.${name}`))
      } else if (schema.additionalProperties === false) {
        problems.push(`${path}.${name} is not allowed`)
      }
    }
  }
  return problems
}

// Parses the model's text as JSON (a ```json fence around it is tolerated) and checks it against the schema.
// Returns { parsedOutput } or { problem }.
export function parseAndValidateJson(rawText, jsonSchema) {
  const unfenced = String(rawText ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  let parsedOutput
  try {
    parsedOutput = JSON.parse(unfenced)
  } catch {
    return { problem: 'the reply is not valid JSON' }
  }
  const problems = findJsonSchemaProblems(parsedOutput, jsonSchema)
  if (problems.length > 0) return { problem: problems.slice(0, 5).join('; ') }
  return { parsedOutput }
}
