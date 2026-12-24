import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EscalatedConversations } from './EscalatedConversations.jsx'

function buildConversations(count) {
  return Array.from({ length: count }, (_unused, index) => ({
    id: `c${index + 1}`,
    customerName: `Customer ${index + 1}`,
    channel: 'web_widget',
    status: 'escalated',
    mode: 'human',
    createdAt: '2026-12-24T10:00:00Z',
    lastMessage: null,
  }))
}

function renderList(properties) {
  const onSelect = vi.fn()
  render(<EscalatedConversations onSelect={onSelect} {...properties} />, { wrapper: MemoryRouter })
  return onSelect
}

afterEach(cleanup)

describe('EscalatedConversations', () => {
  it('opens the chosen conversation', () => {
    const onSelect = renderList({ conversations: buildConversations(1) })
    expect(screen.getByRole('heading').textContent).toBe('1 customer is waiting for a person')
    fireEvent.click(screen.getByRole('button', { name: /Customer 1/ }))
    expect(onSelect).toHaveBeenCalledWith('c1')
  })

  it('shows five at most, with the full count and a link to the rest', () => {
    renderList({ conversations: buildConversations(7) })
    expect(screen.getAllByRole('button')).toHaveLength(5)
    expect(screen.getByRole('heading').textContent).toContain('7 customers')
    expect(screen.getByRole('link', { name: 'See all' })).toBeTruthy()
  })

  it('does not say that nobody is waiting when the request failed', () => {
    renderList({ conversations: null })
    expect(screen.queryByText(/No customer is waiting/)).toBeNull()
    expect(screen.getByRole('status').textContent).toContain('could not be loaded')
  })
})
