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
