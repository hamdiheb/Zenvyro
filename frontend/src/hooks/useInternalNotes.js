import { useCallback, useEffect, useState } from 'react'
import { createInternalNote, listInternalNotes } from '../api/notesApi.js'
import { isAbortError } from '../api/apiClient.js'
import { mergeMessagesById } from './messageListUpdates.js'

const NOTE_PAGE_SIZE = 50
const EMPTY_NOTES_STATE = { conversationId: null, notes: [], hasLoadFailed: false, draftText: '' }

async function loadAllNotes(conversationId, signal) {
  let notes = []
  let cursor
  do {
    const page = await listInternalNotes(conversationId, { cursor, limit: NOTE_PAGE_SIZE, signal })
    notes = [...page.notes, ...notes]
    cursor = page.nextCursor
  } while (cursor)
  return notes
}

// The internal notes of one conversation (#221), and the note being written. The unsent text lives here, not in the
// composer, because the composer leaves the screen while a reply is under review.
export function useInternalNotes(conversationId) {
  const [notesState, setNotesState] = useState(EMPTY_NOTES_STATE)

  // Every change is for one conversation. The first change for another conversation starts from empty, and a late
  // answer for a conversation that is no longer open is dropped by the caller.
  const updateNotes = useCallback((changedConversationId, update) => {
    setNotesState((currentState) =>
      update(
        currentState.conversationId === changedConversationId
          ? currentState
          : { ...EMPTY_NOTES_STATE, conversationId: changedConversationId },
      ),
    )
  }, [])

  // Counts up when the notes must load again, for example after a reconnect (#193).
  const [reloadNumber, setReloadNumber] = useState(0)
  const reloadNotes = useCallback(() => setReloadNumber((currentNumber) => currentNumber + 1), [])

  useEffect(() => {
    if (!conversationId) {
      return undefined
    }
    const abortController = new AbortController()
    loadAllNotes(conversationId, abortController.signal)
      .then((loadedNotes) => {
        if (!abortController.signal.aborted) {
          // Merged, because a live note can arrive before this answer.
          updateNotes(conversationId, (state) => ({ ...state, notes: mergeMessagesById(state.notes, loadedNotes), hasLoadFailed: false }))
        }
      })
      .catch((error) => {
        if (!isAbortError(error) && !abortController.signal.aborted) {
          updateNotes(conversationId, (state) => ({ ...state, hasLoadFailed: true }))
        }
      })
    return () => abortController.abort()
  }, [conversationId, updateNotes, reloadNumber])

  // Ignores notes for any conversation other than the one on screen.
  const appendNote = useCallback(
    (note) => {
      if (note.conversationId === conversationId) {
        updateNotes(conversationId, (state) => ({ ...state, notes: mergeMessagesById(state.notes, [note]) }))
      }
    },
    [conversationId, updateNotes],
  )

  const setDraftText = useCallback(
    (draftText) => updateNotes(conversationId, (state) => ({ ...state, draftText })),
    [conversationId, updateNotes],
  )

  // Rejects when the note was not saved; the text then stays in the composer.
  const addNote = useCallback(
    async (body) => {
      const { note } = await createInternalNote(conversationId, body)
      // The person may have opened another conversation meanwhile: then there is nothing on screen to change.
      setNotesState((currentState) =>
        currentState.conversationId === conversationId
          ? { ...currentState, notes: mergeMessagesById(currentState.notes, [note]), draftText: '' }
          : currentState,
      )
    },
    [conversationId],
  )

  const currentState = notesState.conversationId === conversationId ? notesState : EMPTY_NOTES_STATE
  return {
    notes: currentState.notes,
    hasLoadFailed: currentState.hasLoadFailed,
    draftText: currentState.draftText,
    setDraftText,
    appendNote,
    reloadNotes,
    addNote,
  }
}
