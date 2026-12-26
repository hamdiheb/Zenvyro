import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConversationThreadPane } from './ConversationThreadPane.jsx'

vi.mock('../ThreadHeader', () => ({ ThreadHeader: () => null }))
vi.mock('../ReplyComposer', () => ({ ReplyComposer: () => null }))

afterEach(cleanup)

const HANDED_OVER = {
  id: 'conversation-id',
  customerName: 'Riley Customer',
  mode: 'human',
  status: 'escalated',
  handoffSummary: 'The customer is waiting for a parcel.',
  handoffSummaryAt: '2026-12-26T10:00:00Z',
}

function renderThread(changes) {
  render(
    <ConversationThreadPane
      conversation={{ ...HANDED_OVER, ...changes }}
      messages={[]}
      internalNotes={{ notes: [] }}
      copilot={{ draft: null }}
    />,
  )
}

describe('the AI summary above the thread (#213)', () => {
  it('is there for the person who takes over', () => {
    renderThread()
    expect(screen.getByText('The customer is waiting for a parcel.')).toBeTruthy()
  })

  it.each([
    ['the AI has the conversation back', { mode: 'ai', status: 'open' }],
    ['the conversation is resolved', { status: 'resolved' }],
    ['there is no summary', { handoffSummary: null }],
  ])('is gone when %s', (situation, changes) => {
    renderThread(changes)
    expect(screen.queryByText(/AI summary/)).toBeNull()
  })
})
