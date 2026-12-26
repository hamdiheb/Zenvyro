import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ConversationListItem } from '../ConversationListItem'
import { AiSignalsCard } from './AiSignalsCard.jsx'

afterEach(cleanup)

const CONVERSATION = { id: 'conversation-id', customerName: 'Riley Customer', channel: 'web_widget', mode: 'human', status: 'open', createdAt: '2026-12-26T10:00:00Z' }
const renderItem = (changes) =>
  render(<ConversationListItem conversation={{ ...CONVERSATION, ...changes }} isSelected={false} onSelect={() => {}} />)

describe('AI signals (#212)', () => {
  it('shows topic and mood in words, and an unknown topic as it is', () => {
    render(<AiSignalsCard category="refund_or_cancellation" sentiment="negative" />)
    expect(screen.getByText('Refund or cancellation')).toBeTruthy()
    expect(screen.getByText('Negative')).toBeTruthy()
    cleanup()
    render(<AiSignalsCard category="new_topic" sentiment={null} />)
    expect(screen.getByText('new_topic')).toBeTruthy()
    expect(screen.queryByText('Mood')).toBeNull()
  })

  it('shows nothing for a conversation the AI never read', () => {
    const { container } = render(<AiSignalsCard category={null} sentiment={null} />)
    expect(container.innerHTML).toBe('')
  })

  it('marks an unhappy customer in the list until the conversation is resolved', () => {
    renderItem({ sentiment: 'negative' })
    expect(screen.getByText('Unhappy')).toBeTruthy()
    cleanup()
    renderItem({ sentiment: 'negative', status: 'resolved' })
    expect(screen.queryByText('Unhappy')).toBeNull()
    cleanup()
    renderItem({ sentiment: 'neutral' })
    expect(screen.queryByText('Unhappy')).toBeNull()
  })
})
