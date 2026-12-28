import { useCallback, useState } from 'react'
import { useMatch, useNavigate, useSearchParams } from 'react-router-dom'
import { MessagesSquare } from 'lucide-react'
import { t } from '../i18n/staffTexts.js'
import { StaffPage } from '../components/layout/StaffPage'
import { ConversationListPane } from '../components/inbox/ConversationListPane'
import { ConversationThreadPane } from '../components/inbox/ConversationThreadPane'
import { ConversationDetailsPane } from '../components/inbox/ConversationDetailsPane'
import { ReconnectingBanner } from '../components/ui/ReconnectingBanner'
import { EmptyState } from '../components/ui/EmptyState'
import { Spinner } from '../components/ui/Spinner'
import {
  handConversationToAi,
  setConversationLabels,
  takeOverConversation,
  updateConversation,
} from '../api/conversationsApi.js'
import { ModeControls } from '../components/inbox/ModeControls'
import { EscalateDialog } from '../components/inbox/EscalateDialog'
import { useConversationEvents } from '../hooks/useConversationEvents.js'
import { useMarkConversationRead } from '../hooks/useMarkConversationRead.js'
import { useReplyTyping } from '../hooks/useReplyTyping.js'
import { useStaffNotifications } from '../hooks/useStaffNotifications.jsx'
import { useStaffMembers } from '../hooks/useStaffMembers.js'
import { useAiSettings } from '../hooks/useAiSettings.js'
import { readDay, startOfDay } from '../utils/dayBounds.js'
import { canHandBackToAi, canSendUnreviewed, isStaffManager } from '../utils/staffRoles.js'
import {
  ACTION_REQUEST_CHANGED_EVENT,
  CONVERSATION_CREATED_EVENT,
  CONVERSATION_DELETED_EVENT,
  CONVERSATION_UPDATED_EVENT,
  NOTE_CREATED_EVENT,
} from '../hooks/realtimeEventNames.js'
import { useConversation } from '../hooks/useConversation.js'
import { useConversationList } from '../hooks/useConversationList.js'
import { useDebouncedValue } from '../hooks/useDebouncedValue.js'
import { useConversationMessages } from '../hooks/useConversationMessages.js'
import { useCannedResponses } from '../hooks/useCannedResponses.js'
import { useIsReconnecting } from '../hooks/useIsReconnecting.js'
import { useInternalNotes } from '../hooks/useInternalNotes.js'
import { useLabels } from '../hooks/useLabels.js'
import { useTeams } from '../hooks/useTeams.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import {
  useConversationRoom,
  useMessageCreatedListener,
  useRealtimeEventListener,
  useRealtimeSocket,
} from '../hooks/useRealtimeSocket.js'
import { useToast } from '../hooks/useToast.jsx'
import { useCopilotDraft } from '../hooks/useCopilotDraft.js'
import { useAiTyping } from '../hooks/useAiTyping.js'
import styles from './AgentInboxPage.module.css'

const LIST_VIEWS = ['mine', 'unassigned', 'all']
const LIST_STATUSES = ['open', 'pending', 'resolved', 'escalated']
const CONFLICT_STATUS_CODE = 409
const SEARCH_DELAY_MILLISECONDS = 300
// The server refuses shorter ones.
const SEARCH_MINIMUM_LENGTH = 2
const WIDE_SCREEN_MINIMUM_WIDTH = 1200

const STATUS_CHANGE_MESSAGES = {
  open: t('Conversation reopened.'),
  pending: t('Conversation marked as pending.'),
  resolved: t('Conversation resolved.'),
  escalated: t('Conversation escalated.'),
}

// The three-pane agent inbox (3.jpeg). The filters live in the query string, so "Assigned to me" in the sidebar is just
// /agent?view=mine. The search text does not: it is often a customer's name, and addresses stay in the browser history.
export function AgentInboxPage() {
  // /agent and /agent/conversations/:conversationId are both this page, so it does not remount between them.
  const conversationId = useMatch('/agent/conversations/:conversationId')?.params.conversationId
  const navigate = useNavigate()
  const [searchParameters, setSearchParameters] = useSearchParams()
  const { currentUser } = useCurrentUser()
  const { showToast } = useToast()
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false)
  const [isSavingActions, setIsSavingActions] = useState(false)
  const [isChangingMode, setIsChangingMode] = useState(false)
  const [isEscalateDialogOpen, setIsEscalateDialogOpen] = useState(false)
  const { staffMembers, nameFor } = useStaffMembers()
  const { settings: aiSettings } = useAiSettings()
  // The details pane starts open on wide screens and closed where it would cover the thread.
  const [isDetailsOpen, setIsDetailsOpen] = useState(() => window.innerWidth >= WIDE_SCREEN_MINIMUM_WIDTH)
  const { labels: allLabels, createNewLabel } = useLabels()
  const { teams } = useTeams()

  const requestedView = searchParameters.get('view')
  const requestedStatus = searchParameters.get('status')
  const view = LIST_VIEWS.includes(requestedView) ? requestedView : 'all'
  const status = LIST_STATUSES.includes(requestedStatus) ? requestedStatus : ''

  const moreFilters = {
    labelId: searchParameters.get('label') ?? '',
    assigneeId: searchParameters.get('assignee') ?? '',
    teamId: searchParameters.get('team') ?? '',
    from: readDay(searchParameters.get('from')),
    to: readDay(searchParameters.get('to')),
  }
  const [searchText, setSearchText] = useState('')
  const trimmedSearch = useDebouncedValue(searchText.trim(), SEARCH_DELAY_MILLISECONDS)
  const search = trimmedSearch.length >= SEARCH_MINIMUM_LENGTH ? trimmedSearch : ''

  const conversationList = useConversationList(
    {
      view,
      status,
      search,
      labelId: moreFilters.labelId,
      assignedAgentId: moreFilters.assigneeId,
      teamId: moreFilters.teamId,
      activeFrom: startOfDay(moreFilters.from),
      // The whole last day counts.
      activeTo: startOfDay(moreFilters.to, 1),
    },
    currentUser?.id,
  )
  const selectedConversation = useConversation(conversationId)
  const conversationMessages = useConversationMessages(conversationId)
  useMarkConversationRead(conversationId, conversationMessages.messages)
  const { unreadCounts, onlineUserIds } = useStaffNotifications()
  const internalNotes = useInternalNotes(conversationId)
  const { cannedResponses } = useCannedResponses()
  const { storeConversation, dropConversation, refresh: refreshConversationList } = conversationList
  const { setConversation, reloadConversation } = selectedConversation
  const { appendMessage } = conversationMessages

  const realtimeSocket = useRealtimeSocket()
  const isReconnecting = useIsReconnecting(realtimeSocket)
  const isAiTyping = useAiTyping(realtimeSocket, conversationId)
  const reportReplyTyping = useReplyTyping(realtimeSocket, conversationId)
  const handleCopilotError = useCallback(
    (error) => {
      // The server's message explains blocking (422), stale (409) and permission (403) problems.
      showToast({ tone: 'error', message: error.message })
    },
    [showToast],
  )

  const copilot = useCopilotDraft({
    conversationId,
    mode: selectedConversation.conversation?.mode,
    status: selectedConversation.conversation?.status,
    realtimeSocket,
    onMessageSent: appendMessage,
    onError: handleCopilotError,
  })

  // Live messages arrive from the moment the room is joined, so ask for the ones before that. After a reconnect the
  // conversation, its notes and the open draft may have changed too.
  useConversationRoom(realtimeSocket, conversationId, ({ isRejoin }) => {
    conversationMessages.catchUp()
    if (isRejoin) {
      reloadConversation()
      internalNotes.reloadNotes()
      copilot.reloadDraft()
    }
  })
  useRealtimeEventListener(realtimeSocket, 'connect', refreshConversationList)
  useMessageCreatedListener(realtimeSocket, (realtimeEvent) => {
    appendMessage(realtimeEvent.message)
    if (realtimeEvent.conversationId === conversationId && realtimeEvent.message.senderType === 'customer') {
      // The open review then shows its "the customer wrote again" warning.
      copilot.reloadDraft()
    }
  })
  useRealtimeEventListener(realtimeSocket, NOTE_CREATED_EVENT, (realtimeEvent) => internalNotes.appendNote(realtimeEvent.note))
  // New conversations, and every change to one (a message, a takeover, a status), arrive on the business room.
  useRealtimeEventListener(realtimeSocket, CONVERSATION_CREATED_EVENT, (realtimeEvent) =>
    storeConversation(realtimeEvent.conversation),
  )
  useRealtimeEventListener(realtimeSocket, CONVERSATION_DELETED_EVENT, (realtimeEvent) => {
    dropConversation(realtimeEvent.conversationId)
    if (realtimeEvent.conversationId === conversationId) {
      reloadConversation()
    }
  })
  useRealtimeEventListener(realtimeSocket, CONVERSATION_UPDATED_EVENT, (realtimeEvent) => {
    if (realtimeEvent?.conversation) {
      setConversation(realtimeEvent.conversation)
      storeConversation(realtimeEvent.conversation)
    }
  })

  // A step of a request (#236) is in the activity too, but does not change the conversation itself.
  const [requestStepCount, setRequestStepCount] = useState(0)
  useRealtimeEventListener(realtimeSocket, ACTION_REQUEST_CHANGED_EVENT, ({ actionRequest }) => {
    if (actionRequest.conversationId === conversationId) {
      setRequestStepCount((count) => count + 1)
    }
  })

  // changes: names and values of the query string; an empty value removes the filter.
  const updateFilters = useCallback(
    (changes) => {
      setSearchParameters((currentParameters) => {
        const nextParameters = new URLSearchParams(currentParameters)
        for (const [filterName, filterValue] of Object.entries(changes)) {
          if (filterValue) {
            nextParameters.set(filterName, filterValue)
          } else {
            nextParameters.delete(filterName)
          }
        }
        return nextParameters
      })
    },
    [setSearchParameters],
  )

  const changeMoreFilters = ({ labelId, assigneeId, teamId, ...days }) =>
    updateFilters({
      ...days,
      ...(labelId === undefined ? {} : { label: labelId }),
      ...(teamId === undefined ? {} : { team: teamId }),
      // "Mine" and "Unassigned" are assignee filters too, so choosing a person goes to "All".
      ...(assigneeId === undefined ? {} : { assignee: assigneeId, ...(assigneeId ? { view: 'all' } : {}) }),
    })

  const selectConversation = (selectedId) => {
    navigate({ pathname: `/agent/conversations/${selectedId}`, search: searchParameters.toString() })
  }

  const returnToList = () => {
    navigate({ pathname: '/agent', search: searchParameters.toString() })
  }

  const storeUpdatedConversation = useCallback(
    (updatedConversation) => {
      setConversation(updatedConversation)
      storeConversation(updatedConversation)
    },
    [setConversation, storeConversation],
  )

  // Returns true when the change was saved. A 409 (a move the state machine refuses, or a conversation that
  // changed elsewhere) reloads the conversation and shows the server's message.
  const changeStatus = async (nextStatus, escalationReason = '') => {
    setIsUpdatingStatus(true)
    try {
      const changes = { status: nextStatus }
      if (nextStatus === 'escalated' && escalationReason) {
        changes.escalationReason = escalationReason
      }
      const updateResponse = await updateConversation(conversationId, changes)
      storeUpdatedConversation(updateResponse.conversation)
      showToast({ tone: 'success', message: STATUS_CHANGE_MESSAGES[nextStatus] })
      return true
    } catch (error) {
      if (error.statusCode === CONFLICT_STATUS_CODE) {
        reloadConversation()
      }
      showToast({ tone: 'error', message: error.message })
      return false
    } finally {
      setIsUpdatingStatus(false)
    }
  }

  // Returns true when the note was saved. On an error the text stays in the composer.
  const addInternalNote = async (noteText) => {
    try {
      await internalNotes.addNote(noteText)
      return true
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
      return false
    }
  }

  const confirmEscalation = async (escalationReason) => {
    const isEscalated = await changeStatus('escalated', escalationReason)
    if (isEscalated) {
      setIsEscalateDialogOpen(false)
    }
    return isEscalated
  }

  // Runs one details-pane change (assign, unassign, labels) and stores the conversation it returns.
  const saveConversationChange = async (requestChange, successMessage) => {
    setIsSavingActions(true)
    try {
      const changeResponse = await requestChange()
      storeUpdatedConversation(changeResponse.conversation)
      if (successMessage) {
        showToast({ tone: 'success', message: successMessage })
      }
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsSavingActions(false)
    }
  }

  // Mode moves through its own commands; PATCH { mode } is refused by the server since #43.
  const changeMode = async (requestModeChange, successMessage) => {
    setIsChangingMode(true)
    try {
      const modeResponse = await requestModeChange(conversationId)
      storeUpdatedConversation(modeResponse.conversation)
      showToast({ tone: 'success', message: successMessage })
    } catch (error) {
      if (error.statusCode === CONFLICT_STATUS_CODE) {
        reloadConversation()
      }
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsChangingMode(false)
    }
  }

  const takeOver = () => changeMode(takeOverConversation, t('You took over. Replies now go through Human Copilot.'))
  const handToAi = () => changeMode(handConversationToAi, t('Conversation handed back to the AI.'))

  const assignToMe = () =>
    saveConversationChange(
      () => updateConversation(conversationId, { assignedAgentId: currentUser.id }),
      t('Conversation assigned to you.'),
    )

  const unassign = () =>
    saveConversationChange(() => updateConversation(conversationId, { assignedAgentId: null }), t('Conversation unassigned.'))

  // The server takes off an assignee who is not in the new team, and may pick the next person at once.
  const setTeam = (teamId) =>
    saveConversationChange(
      () => updateConversation(conversationId, { teamId }),
      teamId ? t('Conversation moved to the team.') : t('Conversation taken off the team.'),
    )

  const setLabels = (labelIds) => saveConversationChange(() => setConversationLabels(conversationId, labelIds))

  const createLabelForPicker = async (newLabelFields) => {
    try {
      return await createNewLabel(newLabelFields)
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
      return null
    }
  }

  const renderThreadArea = () => {
    if (!conversationId) {
      return (
        <EmptyState
          icon={<MessagesSquare size={24} />}
          title={t('No conversation selected')}
          description={t('Pick a conversation from the list to read it and reply.')}
        />
      )
    }
    if (selectedConversation.isLoading) {
      return <Spinner />
    }
    if (!selectedConversation.conversation) {
      return (
        <EmptyState
          icon={<MessagesSquare size={24} />}
          title={t('Conversation not found')}
          description={selectedConversation.errorMessage || t('It may have been removed.')}
        />
      )
    }
    return (
      <ConversationThreadPane
        conversation={selectedConversation.conversation}
        messages={conversationMessages.messages}
        isAiTyping={isAiTyping}
        onReplyTyping={reportReplyTyping}
        isLoadingMessages={conversationMessages.isLoading}
        hasOlderMessages={conversationMessages.hasOlder}
        isLoadingOlderMessages={conversationMessages.isLoadingOlder}
        onLoadOlderMessages={conversationMessages.loadOlder}
        messagesErrorMessage={conversationMessages.errorMessage}
        currentUserId={currentUser?.id}
        internalNotes={internalNotes}
        onAddNote={addInternalNote}
        cannedResponses={cannedResponses}
        copilot={copilot}
        canSendWithoutReview={canSendUnreviewed(currentUser, aiSettings)}
        onStatusChange={changeStatus}
        onEscalate={() => setIsEscalateDialogOpen(true)}
        isUpdatingStatus={isUpdatingStatus}
        onBack={returnToList}
        onToggleDetails={() => setIsDetailsOpen((isOpen) => !isOpen)}
        isDetailsOpen={isDetailsOpen}
        onTakeOver={takeOver}
        isChangingMode={isChangingMode}
        modeControls={
          <ModeControls
            mode={selectedConversation.conversation.mode}
            status={selectedConversation.conversation.status}
            canHandBack={canHandBackToAi(currentUser, aiSettings)}
            onTakeOver={takeOver}
            onHandToAi={handToAi}
            isChangingMode={isChangingMode}
          />
        }
      />
    )
  }

  const hasOpenThread = Boolean(selectedConversation.conversation)
  const conversationActivity = useConversationEvents(
    hasOpenThread ? conversationId : null,
    `${selectedConversation.conversation?.updatedAt}:${requestStepCount}`,
  )

  return (
    <StaffPage title={t('Inbox')} isBodyFlush>
      <div className={styles.page}>
        <ReconnectingBanner isReconnecting={isReconnecting} />
        <div className={`${styles.inbox} ${conversationId ? styles.hasSelection : ''}`}>
          <ConversationListPane
            view={view}
            status={status}
            onViewChange={(nextView) => updateFilters({ view: nextView, ...(nextView === 'all' ? {} : { assignee: '' }) })}
            onStatusChange={(nextStatus) => updateFilters({ status: nextStatus })}
            searchText={searchText}
            onSearchTextChange={setSearchText}
            moreFilters={moreFilters}
            onMoreFiltersChange={changeMoreFilters}
            labels={allLabels}
            staffMembers={staffMembers}
            teams={teams}
            conversations={conversationList.conversations}
            unreadCounts={unreadCounts}
            isLoading={conversationList.isLoading}
            isLoadingMore={conversationList.isLoadingMore}
            hasMore={conversationList.hasMore}
            errorMessage={conversationList.errorMessage}
            onLoadMore={conversationList.loadMore}
            selectedConversationId={conversationId}
            onSelectConversation={selectConversation}
          />
          <div className={`${styles.threadArea} ${hasOpenThread ? styles.threadAreaFilled : ''}`}>{renderThreadArea()}</div>
          {hasOpenThread && isDetailsOpen && (
            <ConversationDetailsPane
              conversation={selectedConversation.conversation}
              currentUser={currentUser}
              nameFor={nameFor}
              activity={conversationActivity}
              allLabels={allLabels}
              isSaving={isSavingActions}
              onAssignToMe={assignToMe}
              onUnassign={unassign}
              onSetLabels={setLabels}
              teams={teams}
              onSetTeam={setTeam}
              onCreateLabel={createLabelForPicker}
              isAssigneeOnline={onlineUserIds.has(selectedConversation.conversation.assignedAgentId)}
              canManageCustomerData={isStaffManager(currentUser)}
              onCustomerDeleted={() => {
                dropConversation(conversationId)
                navigate({ pathname: '/agent', search: searchParameters.toString() })
              }}
              onClose={() => setIsDetailsOpen(false)}
            />
          )}
        </div>
      </div>
      <EscalateDialog
        isOpen={isEscalateDialogOpen}
        onClose={() => setIsEscalateDialogOpen(false)}
        onConfirm={confirmEscalation}
        isSaving={isUpdatingStatus}
      />
    </StaffPage>
  )
}
