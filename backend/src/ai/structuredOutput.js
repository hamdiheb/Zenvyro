import { z } from 'zod'

// One zod schema per kind of AI answer (#183): it becomes the JSON schema the provider gets, and it checks the answer.
// Build the objects with z.strictObject, because providers refuse a strict schema that allows other fields.

// The provider's form. "text or null" is written as one type list, which every provider understands.
export function toProviderJsonSchema(outputSchema) {
  const jsonSchema = z.toJSONSchema(outputSchema, {
    override: ({ jsonSchema: part }) => {
      const types = part.anyOf?.map((option) => (Object.keys(option).length === 1 ? option.type : undefined))
      if (types?.every(Boolean)) {
        delete part.anyOf
        part.type = types
      }
    },
  })
  delete jsonSchema.$schema
  return jsonSchema
}

const describeIssue = ({ path, message }) =>
  `${path.reduce((text, key) => (typeof key === 'number' ? `${text}[${key}]` : `${text}.${key}`), '$')}: ${message}`

// Parses the model's text as JSON (a ```json fence around it is tolerated) and checks it.
// Returns { parsedOutput } or { problem }. The model gets the problem back once, to repair its answer.
export function parseModelOutput(rawText, outputSchema) {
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
  const result = outputSchema.safeParse(parsedOutput)
  if (!result.success) {
    return { problem: result.error.issues.slice(0, 5).map(describeIssue).join('; ') }
  }
  return { parsedOutput: result.data }
}
