import { useCallback, useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import {
  getWidgetSession,
  listWidgetMessagesAfterSequence,
  postWidgetMessage,
  rateWidgetConversation,
  startWidgetSession,
} from '../api/widgetApi.js'
import { CONVERSATION_AI_TYPING_EVENT, MESSAGE_CREATED_EVENT, VISITOR_CONVERSATION_STATE_EVENT } from './realtimeEventNames.js'
import { fetchMissedMessages } from './messageCatchUp.js'
import { mergeMessagesById } from './messageListUpdates.js'
import { usePendingClientMessageId } from './usePendingClientMessageId.js'
import { watchReconnecting } from './useIsReconnecting.js'

const UNAUTHORIZED_STATUS_CODE = 401
// If the "typing" end never arrives (a lost socket event), the dots go away on their own.
const AI_TYPING_TIMEOUT_MILLISECONDS = 45_000
const SOCKET_RETRY_DELAY_MILLISECONDS = 5_000
const WIDGET_KEY_PATTERN = /^wk_[0-9a-f]{32}$/

// The 30-day visitor session lives in the iframe's own localStorage, one entry per widget key.
function buildSessionStorageKey(widgetKey) {
  return `zenvyro.widgetSession.${widgetKey}`
}

function readStoredSessionToken(widgetKey) {
  try {
    return localStorage.getItem(buildSessionStorageKey(widgetKey))
  } catch {
    return null
  }
}

function storeSessionToken(widgetKey, sessionToken) {
  try {
    if (sessionToken) {
      localStorage.setItem(buildSessionStorageKey(widgetKey), sessionToken)
    } else {
      localStorage.removeItem(buildSessionStorageKey(widgetKey))
    }
  } catch {
    // Without storage the chat still works; it just will not resume after a reload.
  }
}

// Runs the visitor side of the chat: resume or start a session, load history, send messages,
// and receive agent replies live over a socket authenticated with the widget session token.
// phase: invalid-key | loading | pre-chat | ready
export function useWidgetChat(widgetKey) {
  const isWidgetKeyValid = WIDGET_KEY_PATTERN.test(widgetKey || '')
  const [sessionToken, setSessionToken] = useState(() => (isWidgetKeyValid ? readStoredSessionToken(widgetKey) : null))
  const [loadedToken, setLoadedToken] = useState(null)
  const [messages, setMessages] = useState([])
  // { status, isRated } of the conversation, null before the first message (#216).
  const [conversationState, setConversationState] = useState(null)
  const [sessionBusinessName, setSessionBusinessName] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [isStarting, setIsStarting] = useState(false)
  const [isAiTyping, setIsAiTyping] = useState(false)
  const [isReconnecting, setIsReconnecting] = useState(false)
  const messagesReference = useRef(messages)

  useEffect(() => {
    messagesReference.current = messages
  })

  const endSession = useCallback(
    (endMessage) => {
      storeSessionToken(widgetKey, null)
      setSessionToken(null)
      setLoadedToken(null)
      setMessages([])
      setConversationState(null)
      setErrorMessage(endMessage || '')
    },
    [widgetKey],
  )

  // Loads the conversation history for the current token (a resumed or a brand-new session).
  useEffect(() => {
    if (!sessionToken) {
      return undefined
    }
    let isCancelled = false
    getWidgetSession(sessionToken)
      .then((sessionResponse) => {
        if (!isCancelled) {
          setMessages(sessionResponse.messages)
          setConversationState(sessionResponse.conversation)
          setSessionBusinessName(sessionResponse.business?.name || '')
          setLoadedToken(sessionToken)
        }
      })
      .catch((error) => {
        if (isCancelled) {
          return
        }
        if (error.statusCode === UNAUTHORIZED_STATUS_CODE) {
          endSession('Your previous chat has ended. Start a new one below.')
        } else {
          setErrorMessage(error.message)
          setLoadedToken(sessionToken)
        }
      })
    return () => {
      isCancelled = true
    }
  }, [sessionToken, endSession])

  // The server puts a visitor socket straight into its own conversation room on connect.
  useEffect(() => {
    if (!loadedToken) {
      return undefined
    }
    const visitorSocket = io({ auth: { widgetSessionToken: loadedToken }, addTrailingSlash: false })
    visitorSocket.on(MESSAGE_CREATED_EVENT, (realtimeEvent) => {
      setMessages((currentMessages) => mergeMessagesById(currentMessages, [realtimeEvent.message]))
      if (realtimeEvent.message?.senderType !== 'customer') {
        setIsAiTyping(false)
      }
    })
    // Every connect asks for what arrived while the visitor was away (#193). A token the server no longer knows
    // ends the chat.
    let isClosed = false
    let retryTimeoutId = null
    const catchUp = async () => {
      try {
        const missedMessages = await fetchMissedMessages(
          (afterSequence) => listWidgetMessagesAfterSequence(loadedToken, afterSequence),
          messagesReference.current,
        )
        if (!isClosed) {
          setMessages((currentMessages) => mergeMessagesById(currentMessages, missedMessages))
        }
      } catch (error) {
        if (!isClosed && error.statusCode === UNAUTHORIZED_STATUS_CODE) {
          endSession('Your chat session has ended. Start a new chat.')
        }
      }
    }
    let hasConnectedBefore = false
    visitorSocket.on('connect', () => {
      catchUp()
      // The conversation may have been resolved while the visitor was away.
      if (hasConnectedBefore) {
        getWidgetSession(loadedToken).then(
          (sessionResponse) => !isClosed && setConversationState(sessionResponse.conversation),
          () => {},
        )
      }
      hasConnectedBefore = true
    })
    visitorSocket.on(VISITOR_CONVERSATION_STATE_EVENT, ({ status, isRated }) => setConversationState({ status, isRated }))
    // Socket.IO reconnects by itself after a network problem, but not after the server closed the socket (every
    // deploy does) or refused it.
    visitorSocket.on('disconnect', (reason) => {
      setIsAiTyping(false)
      if (reason === 'io server disconnect') {
        visitorSocket.connect()
      }
    })
    visitorSocket.on('connect_error', () => {
      if (visitorSocket.active) {
        return
      }
      catchUp()
      clearTimeout(retryTimeoutId)
      retryTimeoutId = setTimeout(() => visitorSocket.connect(), SOCKET_RETRY_DELAY_MILLISECONDS)
    })
    const stopWatching = watchReconnecting(visitorSocket, setIsReconnecting)
    // In AI mode the business's AI answers: show it is writing, like a person typing.
    visitorSocket.on(CONVERSATION_AI_TYPING_EVENT, (realtimeEvent) => {
      setIsAiTyping(Boolean(realtimeEvent?.isTyping))
    })
    return () => {
      isClosed = true
      clearTimeout(retryTimeoutId)
      stopWatching()
      visitorSocket.disconnect()
      setIsAiTyping(false)
      setIsReconnecting(false)
    }
  }, [loadedToken, endSession])

  useEffect(() => {
    if (!isAiTyping) {
      return undefined
    }
    const typingTimeoutId = setTimeout(() => setIsAiTyping(false), AI_TYPING_TIMEOUT_MILLISECONDS)
    return () => clearTimeout(typingTimeoutId)
  }, [isAiTyping])

  const startChat = useCallback(
    async ({ name = '', email = '' } = {}) => {
      setIsStarting(true)
      setErrorMessage('')
      try {
        const startResponse = await startWidgetSession({ widgetKey, name, email })
        storeSessionToken(widgetKey, startResponse.sessionToken)
        setSessionBusinessName(startResponse.business?.name || '')
        setSessionToken(startResponse.sessionToken)
        return true
      } catch (error) {
        setErrorMessage(error.message)
        return false
      } finally {
        setIsStarting(false)
      }
    },
    [widgetKey],
  )

  const pendingClientMessageId = usePendingClientMessageId()

  const sendMessage = useCallback(
    async (messageText) => {
      try {
        // Same text resent after a failure keeps its id, so the server does not save it twice.
        const clientMessageId = pendingClientMessageId.idFor(loadedToken, messageText)
        const sendResponse = await postWidgetMessage(loadedToken, messageText, clientMessageId)
        pendingClientMessageId.clear()
        setMessages((currentMessages) => mergeMessagesById(currentMessages, [sendResponse.message]))
        setErrorMessage('')
        return true
      } catch (error) {
        if (error.statusCode === UNAUTHORIZED_STATUS_CODE) {
          endSession('Your chat session has ended. Start a new chat.')
        } else {
          setErrorMessage(error.message)
        }
        return false
      }
    },
    [loadedToken, endSession, pendingClientMessageId],
  )

  const rateChat = useCallback(
    async (rating) => {
      try {
        const rateResponse = await rateWidgetConversation(loadedToken, rating)
        setConversationState(rateResponse.conversation)
        setErrorMessage('')
        return true
      } catch (error) {
        if (error.statusCode === UNAUTHORIZED_STATUS_CODE) {
          endSession('Your chat session has ended. Start a new chat.')
        } else {
          setErrorMessage(error.message)
        }
        return false
      }
    },
    [loadedToken, endSession],
  )

  let phase = 'pre-chat'
  if (!isWidgetKeyValid) {
    phase = 'invalid-key'
  } else if (sessionToken && loadedToken !== sessionToken) {
    phase = 'loading'
  } else if (loadedToken) {
    phase = 'ready'
  }

  // The business name from the API, once a session exists. Before that the page uses the embed's name.
  return {
    phase,
    messages,
    isAiTyping,
    isReconnecting,
    sessionBusinessName,
    errorMessage,
    isStarting,
    startChat,
    sendMessage,
    isResolved: conversationState?.status === 'resolved',
    isRated: Boolean(conversationState?.isRated),
    rateChat,
  }
}
