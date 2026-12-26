import { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReplyComposer } from './ReplyComposer.jsx'

// #221: the private note tab. The worst mistake here is a note going out as a reply, so that is what is checked.

function ComposerHarness(props) {
  const [noteText, setNoteText] = useState('')
  return <ReplyComposer noteText={noteText} onNoteTextChange={setNoteText} {...props} />
}

function renderComposer(props = {}) {
  const handlers = { onSend: vi.fn().mockResolvedValue(true), onAddNote: vi.fn().mockResolvedValue(true) }
  render(<ComposerHarness isResolved={false} {...handlers} {...props} />)
  return handlers
}

afterEach(cleanup)

describe('ReplyComposer', () => {
  it('sends a note as a note, never as a reply, and keeps the reply text', async () => {
    const { onSend, onAddNote } = renderComposer()
    fireEvent.change(screen.getByLabelText('Reply to customer'), { target: { value: 'Half a reply' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Private note' }))
    expect(screen.getByLabelText('Private note').value).toBe('')
    fireEvent.change(screen.getByLabelText('Private note'), { target: { value: ' Be careful ' } })
    fireEvent.keyDown(screen.getByLabelText('Private note'), { key: 'Enter' })

    await waitFor(() => expect(onAddNote).toHaveBeenCalledWith('Be careful'))
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('tab', { name: 'Reply to customer' }))
    expect(screen.getByLabelText('Reply to customer').value).toBe('Half a reply')
  })

  it('sends a reply for review from the reply tab', async () => {
    const { onSend, onAddNote } = renderComposer()
    fireEvent.change(screen.getByLabelText('Reply to customer'), { target: { value: 'Hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))

    await waitFor(() => expect(onSend).toHaveBeenCalledWith('Hello'))
    expect(onAddNote).not.toHaveBeenCalled()
  })

  it('inserts a canned response without sending it, and then sends it for review like any reply (#222)', async () => {
    const cannedResponses = [
      { id: '1', shortcutText: 'hello', body: 'Hi there!' },
      { id: '2', shortcutText: 'refund', body: 'Return it within 30 days.' },
      { id: '3', shortcutText: 'refund-late', body: 'The 30 days are over.' },
    ]
    const { onSend } = renderComposer({ cannedResponses })
    const textBox = screen.getByLabelText('Reply to customer')
    fireEvent.change(textBox, { target: { value: 'Hi. /ref' } })
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      '/refundReturn it within 30 days.',
      '/refund-lateThe 30 days are over.',
    ])
    fireEvent.keyDown(textBox, { key: 'ArrowDown' })
    fireEvent.keyDown(textBox, { key: 'Enter' })
    expect(textBox.value).toBe('Hi. The 30 days are over.')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(onSend).not.toHaveBeenCalled()

    fireEvent.keyDown(textBox, { key: 'Enter' })
    await waitFor(() => expect(onSend).toHaveBeenCalledWith('Hi. The 30 days are over.'))
  })

  it('closes the menu with Escape, and never opens it for a private note', () => {
    renderComposer({ cannedResponses: [{ id: '1', shortcutText: 'hello', body: 'Hi there!' }] })
    fireEvent.change(screen.getByLabelText('Reply to customer'), { target: { value: '/' } })
    expect(screen.getByRole('listbox')).toBeTruthy()
    fireEvent.keyDown(screen.getByLabelText('Reply to customer'), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: 'Private note' }))
    fireEvent.change(screen.getByLabelText('Private note'), { target: { value: '/' } })
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it.each([
    ['a resolved conversation', { isResolved: true }, /This conversation is resolved/],
    ['AI mode', { isAiMode: true }, /The AI is handling this conversation/],
  ])('allows notes but no replies in %s', (_name, props, notice) => {
    renderComposer(props)
    expect(screen.getByText(notice)).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: 'Private note' }))
    expect(screen.getByLabelText('Private note')).toBeTruthy()
  })
})
