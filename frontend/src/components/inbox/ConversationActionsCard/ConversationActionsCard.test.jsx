import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { describeConversationEvent } from '../../../utils/conversationEventSentences.js'
import { ConversationActionsCard } from './ConversationActionsCard.jsx'

// #230: the team of a conversation, and its sentences in the activity card.

afterEach(cleanup)

const CARD_PROPERTIES = {
  currentUser: { id: 'me', name: 'Ada' },
  nameFor: () => '',
  allLabels: [],
  isSaving: false,
  onAssignToMe: vi.fn(),
  onUnassign: vi.fn(),
  onSetLabels: vi.fn(),
  onCreateLabel: vi.fn(),
}

describe('the team of a conversation', () => {
  it('moves the conversation to a team and off it', () => {
    const onSetTeam = vi.fn()
    const teams = [{ id: 'billing', name: 'Billing' }]
    render(<ConversationActionsCard {...CARD_PROPERTIES} conversation={{ teamId: 'billing' }} teams={teams} onSetTeam={onSetTeam} />)
    expect(screen.getByLabelText('Team').value).toBe('billing')
    fireEvent.change(screen.getByLabelText('Team'), { target: { value: '' } })
    expect(onSetTeam).toHaveBeenCalledWith(null)
  })

  it('shows no team choice while the workspace has no teams', () => {
    render(<ConversationActionsCard {...CARD_PROPERTIES} conversation={{ teamId: null }} onSetTeam={vi.fn()} />)
    expect(screen.queryByLabelText('Team')).toBeNull()
  })

  it.each([
    [{ type: 'assigned', actorType: 'system', details: { newAssigneeId: 'sam', isAutomatic: true } }, 'Assigned automatically to Sam'],
    [{ type: 'team_changed', actorUserId: 'sam', details: { previousTeamId: null, newTeamId: 'one' } }, 'Sam gave it to a team'],
    [{ type: 'team_changed', actorUserId: 'sam', details: { previousTeamId: 'one', newTeamId: 'two' } }, 'Sam moved it to another team'],
    [{ type: 'team_changed', actorUserId: 'sam', details: { previousTeamId: 'one', newTeamId: null } }, 'Sam took it off its team'],
  ])('describes the event', (event, sentence) => {
    expect(describeConversationEvent(event, () => 'Sam')).toBe(sentence)
  })
})
