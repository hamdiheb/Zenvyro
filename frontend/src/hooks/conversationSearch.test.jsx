import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listConversations } from '../api/conversationsApi.js'
import { startOfDay, readDay } from '../utils/dayBounds.js'
import { useConversationList } from './useConversationList.js'

// #223: search and filters are answered by the server; live events respect the filters.

vi.mock('../api/conversationsApi.js', () => ({ listConversations: vi.fn() }))

function conversation(id, changes = {}) {
  return { id, status: 'open', assignedAgentId: null, labels: [], lastMessageAt: '2027-03-15T10:00:00Z', updatedAt: '2027-03-15T10:00:00Z', ...changes }
}

const idsOf = (result) => result.current.conversations.map((item) => item.id)

async function renderList(filters, loaded) {
  listConversations.mockResolvedValue({ conversations: loaded, nextCursor: null })
  const rendered = renderHook((props) => useConversationList(props, 'me'), { initialProps: filters })
  await waitFor(() => expect(rendered.result.current.isLoading).toBe(false))
  return rendered
}

beforeEach(() => vi.clearAllMocks())

describe('inbox search and filters', () => {
  it('asks the server, once per change of the filters', async () => {
    const { rerender } = await renderList({ view: 'all', search: 'refund', labelId: 'vip' }, [conversation('one')])
    expect(listConversations).toHaveBeenCalledWith(expect.objectContaining({ view: 'all', search: 'refund', labelId: 'vip' }))
    rerender({ view: 'all', search: 'refund', labelId: 'vip' })
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)))
    expect(listConversations).toHaveBeenCalledTimes(1)
    rerender({ view: 'all', search: 'refunds', labelId: 'vip' })
    await waitFor(() => expect(listConversations).toHaveBeenCalledTimes(2))
  })

  it('during a search, updates the results but adds no conversation the server did not find', async () => {
    const { result } = await renderList({ view: 'all', search: 'refund' }, [conversation('found')])
    act(() => result.current.storeConversation(conversation('other')))
    expect(idsOf(result)).toEqual(['found'])
    act(() => result.current.storeConversation(conversation('found', { status: 'pending', updatedAt: '2027-03-15T11:00:00Z' })))
    expect(result.current.conversations[0].status).toBe('pending')
  })

  it.each([
    ['label', { labelId: 'vip' }, { labels: [{ id: 'vip' }] }],
    ['assignee', { assignedAgentId: 'ada' }, { assignedAgentId: 'ada' }],
    ['team', { teamId: 'billing' }, { teamId: 'billing' }],
    ['first day', { activeFrom: '2027-03-16T00:00:00Z' }, { lastMessageAt: '2027-03-16T00:00:00Z' }],
    ['last day', { activeTo: '2027-03-15T00:00:00Z' }, { lastMessageAt: '2027-03-14T23:59:59Z' }],
  ])('adds a live conversation only when it fits the %s filter', async (_name, filter, fittingChanges) => {
    const { result } = await renderList({ view: 'all', ...filter }, [])
    act(() => result.current.storeConversation(conversation('does-not-fit')))
    act(() => result.current.storeConversation(conversation('fits', fittingChanges)))
    expect(idsOf(result)).toEqual(['fits'])
  })
})

describe('days in the date filter', () => {
  it('starts and ends at local midnight, and ignores what is not a day', () => {
    expect(startOfDay('2027-03-15')).toBe(new Date(2027, 2, 15).toISOString())
    expect(startOfDay('2027-03-31', 1)).toBe(new Date(2027, 3, 1).toISOString())
    expect(startOfDay('')).toBe('')
    expect(readDay('2027-03-15')).toBe('2027-03-15')
    expect([readDay('15/03/2027'), readDay('2027-13-45'), readDay(null)]).toEqual(['', '', ''])
  })
})
