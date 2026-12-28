import { readFileSync } from 'node:fs'
import { jest } from '@jest/globals'
import { createContainer } from '../../src/bootstrap/createContainer.js'
import { environmentConfig } from '../../src/config/environmentConfig.js'
import { noopRealtimePublisher } from '../../src/realtime/realtimePublisher.js'

// The composition root (#184). These run without a database: a container connects to nothing until its first query.
describe('createContainer', () => {
  it('builds every queue, each with a handler', () => {
    const handlers = createContainer().createJobHandlers({ realtimePublisher: noopRealtimePublisher })
    expect(Object.keys(handlers).sort()).toEqual([
      'autopilot_reply',
      'draft_review',
      'email_delivery',
      'escalation_email',
      'handoff_summary',
      'maintenance',
      'reply_email',
      'webhook_delivery',
      'workspace_deletion',
    ])
    expect(Object.values(handlers).every((queue) => typeof queue.handle === 'function')).toBe(true)
  })

  it('uses the AI client and the settings it is given', () => {
    const aiClient = { completeJson: jest.fn() }
    const config = { ...environmentConfig, port: 1 }
    const container = createContainer({ aiClient, config })
    expect(container.aiClient).toBe(aiClient)
    expect(container.config.port).toBe(1)
  })

  it('gives each container its own AI client, so a circuit breaker is not shared by accident', () => {
    expect(createContainer().aiClient).not.toBe(createContainer().aiClient)
  })

  it.each(['server.js', 'worker.js'])('%s starts from the container and wires no jobs itself', (fileName) => {
    const source = readFileSync(new URL(`../../src/${fileName}`, import.meta.url), 'utf8')
    expect(source).toContain('createContainer()')
    expect(source).not.toMatch(/jobHandlers|createJobWorker|databasePool\.js/)
  })
})
