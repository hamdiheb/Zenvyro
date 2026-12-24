import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SuggestedReplyReviewPanel } from './SuggestedReplyReviewPanel.jsx'

const DRAFT_TEXT = 'We will refund you tomorrow.'

function renderPanel({ canApprove = true, ...revisionChanges } = {}) {
  const onApprove = vi.fn()
  const draft = {
    status: 'awaiting_approval',
    canApprove,
    currentRevision: {
      reviewStatus: 'completed',
      inputBody: DRAFT_TEXT,
      suggestedBody: 'We will review your refund request.',
      verdicts: { grammar: 'passed', policy: 'failed', tone: 'passed' },
      issues: [],
      isBlocking: false,
      ...revisionChanges,
    },
  }
  render(<SuggestedReplyReviewPanel draft={draft} isBusy={false} onApprove={onApprove} onEdit={vi.fn()} onDiscard={vi.fn()} />)
  return { onApprove, approveButton: screen.getByRole('button', { name: 'Approve and send' }) }
}

afterEach(cleanup)

describe('SuggestedReplyReviewPanel', () => {
  it('shows the suggestion first and the agent\'s own draft on request', () => {
    const { onApprove, approveButton } = renderPanel()
    expect(screen.queryByText(DRAFT_TEXT)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show my draft' }))
    expect(screen.getByText(DRAFT_TEXT)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(approveButton)
    expect(onApprove).toHaveBeenCalledTimes(1)
  })

  it('says why a reply that breaks a rule cannot be sent', () => {
    const { approveButton } = renderPanel({ canApprove: false, isBlocking: true })
    expect(approveButton.disabled).toBe(true)
    expect(screen.getByRole('alert').textContent).toContain('breaks a business rule')
  })

  it('shows the draft and the reason when the review has no text to suggest', () => {
    const { approveButton } = renderPanel({ canApprove: false, suggestedBody: null })
    expect(approveButton.disabled).toBe(true)
    expect(screen.getByText(DRAFT_TEXT)).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('no suggested text')
  })
})
