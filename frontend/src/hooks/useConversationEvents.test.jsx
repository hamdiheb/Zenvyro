import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { listConversationEvents } from '../api/conversationsApi.js'
import { ConversationActivityCard } from '../components/inbox/ConversationActivityCard'
import { useConversationEvents } from './useConversationEvents.js'

vi.mock('../api/conversationsApi.js', () => ({ listConversationEvents: vi.fn() }))
vi.mock('../utils/conversationEventSentences.js', () => ({ describeConversationEvent: (event) => `Event ${event.id}` }))

const eventsOf = (...ids) => ids.map((id) => ({ id: String(id), createdAt: '2027-03-15T10:00:00Z' }))
const shownEvents = () => screen.queryAllByText(/^Event /).map((node) => node.textContent)

function Activity({ conversationId = 'a', refreshKey = 1 }) {
  const { loadEarlier, ...activity } = useConversationEvents(conversationId, refreshKey)
  return <ConversationActivityCard {...activity} onLoadEarlier={loadEarlier} nameFor={() => ''} />
}

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('conversation activity in pages (#187)', () => {
  it('adds earlier events on request, says so when that fails, and keeps them after a refresh', async () => {
    listConversationEvents.mockResolvedValueOnce({ events: eventsOf(3, 4), nextCursor: '3' })
    const { rerender } = render(<Activity />)
    await waitFor(() => expect(shownEvents()).toEqual(['Event 4', 'Event 3']))

    listConversationEvents.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByRole('button', { name: 'Show earlier activity' }))
    expect(await screen.findByText('Earlier activity could not be loaded.')).toBeTruthy()

    listConversationEvents.mockResolvedValueOnce({ events: eventsOf(1, 2), nextCursor: null })
    fireEvent.click(screen.getByRole('button', { name: 'Show earlier activity' }))
    await waitFor(() => expect(shownEvents()).toEqual(['Event 4', 'Event 3', 'Event 2', 'Event 1']))
    expect(listConversationEvents).toHaveBeenLastCalledWith('a', { cursor: '3' })
    expect(screen.queryByRole('button', { name: 'Show earlier activity' })).toBeNull()

    listConversationEvents.mockResolvedValueOnce({ events: eventsOf(4, 5), nextCursor: '4' })
    rerender(<Activity refreshKey={2} />)
    await waitFor(() => expect(shownEvents()).toEqual(['Event 5', 'Event 4', 'Event 3', 'Event 2', 'Event 1']))
    expect(screen.queryByRole('button', { name: 'Show earlier activity' })).toBeNull()
  })

  it('starts again for another conversation, and after a gap', async () => {
    listConversationEvents.mockResolvedValueOnce({ events: eventsOf(1, 2), nextCursor: null })
    const { rerender } = render(<Activity />)
    await waitFor(() => expect(shownEvents()).toHaveLength(2))

    listConversationEvents.mockResolvedValueOnce({ events: eventsOf(8, 9), nextCursor: '8' })
    rerender(<Activity refreshKey={2} />)
    await waitFor(() => expect(shownEvents()).toEqual(['Event 9', 'Event 8']))
    expect(screen.getByRole('button', { name: 'Show earlier activity' })).toBeTruthy()

    listConversationEvents.mockResolvedValueOnce({ events: eventsOf(20), nextCursor: null })
    rerender(<Activity conversationId="b" refreshKey={2} />)
    await waitFor(() => expect(shownEvents()).toEqual(['Event 20']))
  })
})
