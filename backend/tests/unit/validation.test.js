import { z } from 'zod'
import { parseModelOutput, toProviderJsonSchema } from '../../src/ai/structuredOutput.js'
import { atLeastOneOf, optionalText, pageCursor, pageLimit, queryText, requiredText, trueOrFalse } from '../../src/validation/fields.js'
import { validate } from '../../src/validation/validate.js'

function run(schemas, request) {
  let problem
  validate(schemas)(request, null, (error) => {
    problem = error
  })
  return problem ?? request
}

describe('validate (#183)', () => {
  const body = z.object({ name: requiredText('name', 5), note: optionalText('note', 3), isOn: trueOrFalse('isOn must be true or false.') })

  test('keeps the known fields, trimmed, and turns an empty optional text into null', () => {
    expect(run({ body }, { body: { name: ' Ada ', isOn: true, role: 'owner' } }).validatedBody).toEqual({ name: 'Ada', note: null, isOn: true })
  })

  test.each([undefined, null, [], 'text', {}, { name: 7 }, { name: '  ' }, { name: 'Too long' }])('names the first wrong field of %j', (input) => {
    expect(run({ body }, { body: input })).toMatchObject({ code: 'validation_failed', message: 'name is required and must be 1 to 5 characters.' })
  })

  test('an update returns only what was sent, and needs at least one field', () => {
    const update = atLeastOneOf({ name: requiredText('name', 5), note: optionalText('note', 3) }, 'Send name or note.')
    expect(run({ body: update }, { body: { note: '' } }).validatedBody).toEqual({ note: null })
    expect(run({ body: update }, { body: { other: 1 } }).message).toBe('Send name or note.')
    expect(run({ body: update }, { body: { name: null } }).message).toMatch(/^name is required/)
  })

  test('query values may be left out, but appear only once', () => {
    const query = z.object({ status: queryText((value) => value === 'open', 'status must be open.'), limit: pageLimit, cursor: pageCursor })
    expect(run({ query }, { query: {} }).validatedQuery).toEqual({ status: null, limit: 20, cursor: null })
    expect(run({ query }, { query: { status: ['open', 'open'] } }).message).toBe('Each query parameter may appear only once.')
    expect(run({ query }, { query: { status: 'closed' } }).message).toBe('status must be open.')
    expect(run({ query }, { query: { cursor: 'abc' } }).message).toBe('Cursor is not valid.')
  })
})

describe('structured output of the AI (#183)', () => {
  const schema = z.strictObject({ ruleId: z.string().nullable(), kind: z.enum(['a', 'b']), items: z.array(z.strictObject({ text: z.string().max(3) })) })

  test('gives the provider a strict JSON schema', () => {
    expect(toProviderJsonSchema(schema)).toEqual({
      type: 'object',
      properties: {
        ruleId: { type: ['string', 'null'] },
        kind: { type: 'string', enum: ['a', 'b'] },
        items: {
          type: 'array',
          items: { type: 'object', properties: { text: { type: 'string', maxLength: 3 } }, required: ['text'], additionalProperties: false },
        },
      },
      required: ['ruleId', 'kind', 'items'],
      additionalProperties: false,
    })
  })

  test('accepts a fenced answer, and says where a wrong one is wrong', () => {
    const answer = { ruleId: null, kind: 'a', items: [{ text: 'abc' }] }
    expect(parseModelOutput(`\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``, schema)).toEqual({ parsedOutput: answer })
    expect(parseModelOutput('Sure!', schema)).toEqual({ problem: 'the reply is not valid JSON' })
    const { problem } = parseModelOutput(JSON.stringify({ kind: 'c', items: [{ text: 'abcd' }], extra: 1 }), schema)
    for (const path of ['$.ruleId', '$.kind', '$.items[0].text', 'extra']) expect(problem).toContain(path)
  })
})
