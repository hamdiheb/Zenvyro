import { metrics } from '@opentelemetry/api'
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics'

// A real SDK meter provider, registered before metrics.js is loaded, so its instruments record for real.
const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE)
const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 60_000 })
const meterProvider = new MeterProvider({ readers: [reader] })
metrics.setGlobalMeterProvider(meterProvider)
const { recordAutopilotOutcome, withEventMetrics } = await import('../../src/observability/metrics.js')

async function collectPoints(metricName) {
  exporter.reset()
  await reader.forceFlush()
  const allMetrics = exporter.getMetrics().flatMap((resource) => resource.scopeMetrics.flatMap((scope) => scope.metrics))
  const metric = allMetrics.find((candidate) => candidate.descriptor.name === metricName)
  return (metric?.dataPoints ?? []).map((point) => ({ attributes: point.attributes, value: point.value }))
}

afterAll(async () => {
  await meterProvider.shutdown()
  metrics.disable()
})

describe('withEventMetrics', () => {
  test('counts conversations by channel and country, and messages by sender, then publishes', async () => {
    const published = []
    const publisher = withEventMetrics({ publish: (events) => published.push(...events) })
    const events = [
      { type: 'conversation.created', businessId: 'b', conversation: { channel: 'widget', origin: { countryCode: 'ES' } } },
      { type: 'conversation.created', businessId: 'b', conversation: { channel: 'widget', origin: { countryCode: null } } },
      { type: 'message.created', businessId: 'b', conversationId: 'c', message: { sender_type: 'customer' } },
      { type: 'message.created', businessId: 'b', conversationId: 'c', message: { sender_type: 'ai' } },
      { type: 'message.created', businessId: 'b', conversationId: 'c', message: { sender_type: 'customer' } },
      { type: 'conversation.updated', businessId: 'b', conversation: {} },
    ]

    publisher.publish(events)

    expect(published).toEqual(events)
    expect(await collectPoints('zenvyro.chat.conversations.started')).toEqual(expect.arrayContaining([
      { attributes: { channel: 'widget', country: 'ES' }, value: 1 },
      { attributes: { channel: 'widget', country: 'unknown' }, value: 1 },
    ]))
    expect(await collectPoints('zenvyro.chat.messages')).toEqual(expect.arrayContaining([
      { attributes: { sender: 'customer' }, value: 2 },
      { attributes: { sender: 'ai' }, value: 1 },
    ]))
  })

  test('never adds an id or a free-text value as an attribute', async () => {
    const publisher = withEventMetrics({ publish: () => {} })

    publisher.publish([
      { type: 'conversation.created', conversation: { channel: 'widget', origin: { countryCode: 'not a code' } } },
      { type: 'message.created', message: { sender_type: 'someone@example.com' } },
    ])

    const conversationPoints = await collectPoints('zenvyro.chat.conversations.started')
    const messagePoints = await collectPoints('zenvyro.chat.messages')
    const attributeValues = [...conversationPoints, ...messagePoints].flatMap((point) => Object.values(point.attributes))
    expect(attributeValues).not.toContain('not a code')
    expect(attributeValues).not.toContain('someone@example.com')
    expect(messagePoints).toEqual(expect.arrayContaining([{ attributes: { sender: 'other' }, value: 1 }]))
  })
})

describe('recordAutopilotOutcome', () => {
  test('counts answers and escalations by code', async () => {
    recordAutopilotOutcome({ outcome: 'answered' })
    recordAutopilotOutcome({ outcome: 'escalated', code: 'needs_human' })
    recordAutopilotOutcome({ outcome: 'escalated', code: 'needs_human' })

    expect(await collectPoints('zenvyro.autopilot.outcomes')).toEqual(expect.arrayContaining([
      { attributes: { outcome: 'answered', code: 'none' }, value: 1 },
      { attributes: { outcome: 'escalated', code: 'needs_human' }, value: 2 },
    ]))
  })
})
