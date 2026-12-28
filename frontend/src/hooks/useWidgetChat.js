import { useCallback, useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import {
  getWidgetSession,
  listWidgetMessagesAfterSequence,
  postWidgetMessage,
  rateWidgetConversation,
  startWidgetSession,
} from '../api/widgetApi.js'
import { AGENT_TYPING_EVENT, CONVERSATION_AI_TYPING_EVENT, MESSAGE_CREATED_EVENT, VISITOR_CONVERSATION_STATE_EVENT } from './realtimeEventNames.js'
import { i18n } from '../i18n/index.js'
import { fetchMissedMessages } from './messageCatchUp.js'
import { mergeMessagesById } from './messageListUpdates.js'
import { usePendingClientMessageId } from './usePendingClientMessageId.js'
import { watchReconnecting } from './useIsReconnecting.js'

const UNAUTHORIZED_STATUS_CODE = 401
// The business blocked this customer (#166). The session is kept, so the chat does not offer to start again.
const BLOCKED_STATUS_CODE = 403
// If the "typing" end never arrives (a lost socket event), the dots go away on their own.
const AI_TYPING_TIMEOUT_MILLISECONDS = 45_000
// The server ends a person's typing after 8 seconds without news.
const AGENT_TYPING_TIMEOUT_MILLISECONDS = 12_000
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

// The id of the signed-in customer the stored session was started for, '' for an anonymous visitor (#217). A session
// is only resumed for the same customer: after a sign-out or another sign-in the old chat is not shown.
function readStoredSessionUserId(widgetKey) {
  try {
    return localStorage.getItem(`${buildSessionStorageKey(widgetKey)}.user`) || ''
  } catch {
    return ''
  }
}

function storeSessionToken(widgetKey, sessionToken, userId = '') {
  try {
    if (sessionToken) {
      localStorage.setItem(buildSessionStorageKey(widgetKey), sessionToken)
      localStorage.setItem(`${buildSessionStorageKey(widgetKey)}.user`, userId)
    } else {
      localStorage.removeItem(buildSessionStorageKey(widgetKey))
      localStorage.removeItem(`${buildSessionStorageKey(widgetKey)}.user`)
    }
  } catch {
    // Without storage the chat still works; it just will not resume after a reload.
  }
}

// Runs the visitor side of the chat: resume or start a session, load history, send messages,
// and receive agent replies live over a socket authenticated with the widget session token.
// phase: invalid-key | loading | pre-chat | ready | blocked
//
// identity (#217) is what the host website says about its signed-in customer: null for nobody, or { userId, userHash,
// name, email } (readHostIdentity). A signed identity starts the chat by itself, with no form. The server decides
// whether the signature is right. isIdentityPending: the page has not answered yet, so nothing starts or resumes.
export function useWidgetChat(widgetKey, identity = null, { isIdentityPending = false } = {}) {
  const isWidgetKeyValid = WIDGET_KEY_PATTERN.test(widgetKey || '')
  const identityUserId = isIdentityPending ? undefined : (identity?.userId ?? '')
  // Only a chat that was started for this same customer is resumed.
  const [sessionToken, setSessionToken] = useState(() => {
    const isResumable = isWidgetKeyValid && identityUserId !== undefined && readStoredSessionUserId(widgetKey) === identityUserId
    return isResumable ? readStoredSessionToken(widgetKey) : null
  })
  const autoStartedForReference = useRef(null)
  const [loadedToken, setLoadedToken] = useState(null)
  const [messages, setMessages] = useState([])
  // { status, isRated } of the conversation, null before the first message (#216).
  const [conversationState, setConversationState] = useState(null)
  const [sessionBusinessName, setSessionBusinessName] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [isStarting, setIsStarting] = useState(false)
  const [isAiTyping, setIsAiTyping] = useState(false)
  const [isAgentTyping, setIsAgentTyping] = useState(false)
  const [isReconnecting, setIsReconnecting] = useState(false)
  const [isBlocked, setIsBlocked] = useState(false)
  const messagesReference = useRef(messages)

  useEffect(() => {
    messagesReference.current = messages
  })

  const endSession = useCallback(
    (endMessage) => {
      storeSessionToken(widgetKey, null)
      autoStartedForReference.current = null
      setSessionToken(null)
      setLoadedToken(null)
      setMessages([])
      setConversationState(null)
      setErrorMessage(endMessage || '')
    },
    [widgetKey],
  )

  // Also closes the socket, which would otherwise try to connect again and again.
  const closeBlockedChat = useCallback(() => {
    setIsBlocked(true)
    setLoadedToken(null)
    setMessages([])
    setErrorMessage('')
  }, [])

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
          endSession(i18n.t('widget.chatEnded'))
        } else if (error.statusCode === BLOCKED_STATUS_CODE) {
          closeBlockedChat()
        } else {
          setErrorMessage(error.message)
          setLoadedToken(sessionToken)
        }
      })
    return () => {
      isCancelled = true
    }
  }, [sessionToken, endSession, closeBlockedChat])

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
        setIsAgentTyping(false)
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
          endSession(i18n.t('widget.sessionEnded'))
        } else if (!isClosed && error.statusCode === BLOCKED_STATUS_CODE) {
          closeBlockedChat()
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
      setIsAgentTyping(false)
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
    // A person of the business writes a reply (#232).
    visitorSocket.on(AGENT_TYPING_EVENT, (realtimeEvent) => {
      setIsAgentTyping(Boolean(realtimeEvent?.isTyping))
    })
    return () => {
      isClosed = true
      clearTimeout(retryTimeoutId)
      stopWatching()
      visitorSocket.disconnect()
      setIsAiTyping(false)
      setIsAgentTyping(false)
      setIsReconnecting(false)
    }
  }, [loadedToken, endSession, closeBlockedChat])

  useEffect(() => {
    if (!isAiTyping) {
      return undefined
    }
    const typingTimeoutId = setTimeout(() => setIsAiTyping(false), AI_TYPING_TIMEOUT_MILLISECONDS)
    return () => clearTimeout(typingTimeoutId)
  }, [isAiTyping])

  useEffect(() => {
    if (!isAgentTyping) {
      return undefined
    }
    const typingTimeoutId = setTimeout(() => setIsAgentTyping(false), AGENT_TYPING_TIMEOUT_MILLISECONDS)
    return () => clearTimeout(typingTimeoutId)
  }, [isAgentTyping])

  const startChat = useCallback(
    async ({ name = '', email = '' } = {}) => {
      setIsStarting(true)
      setErrorMessage('')
      try {
        // The name and email the website sent fill what the visitor did not type. They are not signed.
        const startResponse = await startWidgetSession({
          widgetKey,
          name: name || identity?.name || '',
          email: email || identity?.email || '',
          userId: identity?.userId,
          userHash: identity?.userHash,
        })
        storeSessionToken(widgetKey, startResponse.sessionToken, identityUserId ?? '')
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
    [widgetKey, identity, identityUserId],
  )

  // A signed identity starts its chat by itself, without the form (#217). Once per customer id: if it fails, the form
  // shows the error and starts the chat when the visitor asks. Another customer id comes with a new hook (the page
  // is keyed by it), so a chat that belongs to someone else is never shown.
  useEffect(() => {
    if (!isWidgetKeyValid || sessionToken || !identity?.userHash || autoStartedForReference.current === identityUserId) {
      return undefined
    }
    const startTimeoutId = setTimeout(() => {
      autoStartedForReference.current = identityUserId
      startChat()
    }, 0)
    return () => clearTimeout(startTimeoutId)
  }, [isWidgetKeyValid, sessionToken, identity, identityUserId, startChat])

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
          endSession(i18n.t('widget.sessionEnded'))
        } else if (error.statusCode === BLOCKED_STATUS_CODE) {
          closeBlockedChat()
        } else {
          setErrorMessage(error.message)
        }
        return false
      }
    },
    [loadedToken, endSession, closeBlockedChat, pendingClientMessageId],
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
          endSession(i18n.t('widget.sessionEnded'))
        } else if (error.statusCode === BLOCKED_STATUS_CODE) {
          closeBlockedChat()
        } else {
          setErrorMessage(error.message)
        }
        return false
      }
    },
    [loadedToken, endSession, closeBlockedChat],
  )

  // Every message of the chat, for the visitor's copy (#228): the screen holds only the newest ones. null when it failed.
  const loadAllMessages = useCallback(async () => {
    try {
      const allMessages = await fetchMissedMessages((afterSequence) => listWidgetMessagesAfterSequence(loadedToken, afterSequence), [])
      setErrorMessage('')
      return allMessages
    } catch (error) {
      setErrorMessage(error.message)
      return null
    }
  }, [loadedToken])

  let phase = 'pre-chat'
  if (!isWidgetKeyValid) {
    phase = 'invalid-key'
  } else if (isBlocked && sessionToken) {
    phase = 'blocked'
  } else if (identityUserId === undefined || (!sessionToken && identity?.userHash && !errorMessage)) {
    // Waiting for the page to say who is signed in, or for the chat of a signed-in customer to start.
    phase = 'loading'
  } else if (sessionToken && loadedToken !== sessionToken) {
    phase = 'loading'
  } else if (loadedToken) {
    phase = 'ready'
  }

  // The business name from the API, once a session exists. Before that the page uses the embed's name.
  return {
    phase,
    messages,
    isTyping: isAiTyping || isAgentTyping,
    isReconnecting,
    sessionBusinessName,
    errorMessage,
    isStarting,
    startChat,
    sendMessage,
    isResolved: conversationState?.status === 'resolved',
    isRated: Boolean(conversationState?.isRated),
    rateChat,
    loadAllMessages,
  }
}
