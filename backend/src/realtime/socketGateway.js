import { Server as SocketIoServer } from 'socket.io'
import cookieParser from 'cookie-parser'
import { environmentConfig } from '../config/environmentConfig.js'
import { pool } from '../db/databasePool.js'
import { markWidgetSessionsSeen } from '../repositories/widgetSessionsRepository.js'
import { findLiveSessionByTokenHash } from '../repositories/sessionsRepository.js'
import { findConversationForBusiness } from '../repositories/conversationsRepository.js'
import { hashSessionToken } from '../services/sessionTokenService.js'
import { findLiveWidgetSessionForToken } from '../services/widgetSessionService.js'
import { isValidUuid } from '../utils/inputValidation.js'
import { isTrustedOrigin } from '../utils/trustedOrigins.js'
import { createTokenBucket } from '../utils/tokenBucket.js'
import {
  CONVERSATION_JOIN_EVENT,
  CONVERSATION_LEAVE_EVENT,
} from './realtimeEventNames.js'
import {
  buildConversationRoomName,
  buildConversationVisitorRoomName,
  buildBusinessRoomName,
  buildUserRoomName,
  buildSessionRoomName,
  buildWidgetSessionRoomName,
} from './conversationRoomNames.js'
import { registerAgentTyping } from './agentTyping.js'
import { createStaffPresence } from './staffPresence.js'
import { logger } from '../observability/logger.js'
import { recordSocketConnected, recordSocketDisconnected } from '../observability/metrics.js'
import { CONVERSATION_NOT_FOUND_MESSAGE } from '../shared/messages.js'
import { runForBusiness } from '../db/tenantContext.js'

const NOT_SIGNED_IN_MESSAGE = 'You must be signed in.'
const SESSION_ENDED_MESSAGE = 'Your session has ended. Please sign in again.'
const SESSION_CHECK_FAILED_MESSAGE = 'Could not verify your session.'
const WIDGET_SESSION_ENDED_MESSAGE = 'Your chat session has ended. Start a new chat.'
const JOIN_FAILED_MESSAGE = 'Could not join the conversation.'
const TOO_MANY_JOINS_MESSAGE = 'Too many requests. Please wait a moment.'
const ORIGIN_NOT_ALLOWED_MESSAGE = 'Origin not allowed.'
// Each join reads the database (#169). Far above what a person clicking through the inbox needs.
export const CONVERSATION_JOIN_LIMIT = Object.freeze({ capacity: 30, refillPerSecond: 2 })
// How often every live socket's session is checked again (#147): an expired or revoked session that no event
// closed (expiry, a change made in another process) loses its socket within this time.
export const SOCKET_SESSION_CHECK_INTERVAL_MILLISECONDS = 60_000

// Acknowledgements are optional: a client may send an event without a callback.
function acknowledgeRequest(acknowledgeCallback, result) {
  if (typeof acknowledgeCallback === 'function') {
    acknowledgeCallback(result)
  }
}

// Joins the room only when the conversation belongs to the socket's business.
// A conversation from another business gets the same "not found" answer as a missing one.
async function joinConversationRoom(socket, joinRequest, acknowledgeCallback) {
  try {
    if (!socket.data.joinBucket.tryTake()) {
      return acknowledgeRequest(acknowledgeCallback, { isSuccessful: false, error: TOO_MANY_JOINS_MESSAGE })
    }
    // Visitors are placed in their own room on connect and may not join others, so they get the
    // same "not found" answer as any other conversation they cannot see.
    const conversationId = joinRequest?.conversationId
    if (!socket.data.authenticatedUser || !isValidUuid(conversationId)) {
      return acknowledgeRequest(acknowledgeCallback, { isSuccessful: false, error: CONVERSATION_NOT_FOUND_MESSAGE })
    }
    // The session may have ended since the handshake (#147).
    if (!(await isSocketSessionLive(socket))) {
      acknowledgeRequest(acknowledgeCallback, { isSuccessful: false, error: SESSION_ENDED_MESSAGE })
      socket.disconnect(true)
      return undefined
    }

    const { businessId } = socket.data.authenticatedUser
    const conversationRow = await runForBusiness(businessId, () => findConversationForBusiness(pool, { businessId, conversationId }))
    if (!conversationRow) {
      return acknowledgeRequest(acknowledgeCallback, { isSuccessful: false, error: CONVERSATION_NOT_FOUND_MESSAGE })
    }

    await socket.join(buildConversationRoomName(conversationId))
    return acknowledgeRequest(acknowledgeCallback, { isSuccessful: true, conversationId })
  } catch (error) {
    logger.error('Joining conversation room failed:', error)
    return acknowledgeRequest(acknowledgeCallback, { isSuccessful: false, error: JOIN_FAILED_MESSAGE })
  }
}

async function leaveConversationRoom(socket, leaveRequest, acknowledgeCallback) {
  const conversationId = leaveRequest?.conversationId
  if (!isValidUuid(conversationId)) {
    return acknowledgeRequest(acknowledgeCallback, { isSuccessful: false, error: CONVERSATION_NOT_FOUND_MESSAGE })
  }

  await socket.leave(buildConversationRoomName(conversationId))
  return acknowledgeRequest(acknowledgeCallback, { isSuccessful: true, conversationId })
}

// The browser sends the same HttpOnly session cookie that the REST API uses, so the socket
// is checked against the sessions table exactly like a REST request.
// A socket that sends a widget session token is always a visitor, even if a staff cookie comes with it:
// the widget iframe shares the staff app's origin, so a browser signed in as staff sends both.
async function authenticateSocketConnection(socket, nextFunction) {
  try {
    if (socket.handshake.auth?.widgetSessionToken !== undefined) {
      return await authenticateWidgetVisitor(socket, nextFunction)
    }
    const sessionToken = socket.request.cookies?.[environmentConfig.sessionCookieName]
    if (!sessionToken) {
      return nextFunction(new Error(NOT_SIGNED_IN_MESSAGE))
    }

    const sessionRow = await findLiveSessionByTokenHash(pool, hashSessionToken(sessionToken))
    if (!sessionRow) {
      return nextFunction(new Error(SESSION_ENDED_MESSAGE))
    }

    socket.data.authenticatedUser = {
      id: sessionRow.id,
      businessId: sessionRow.business_id,
      name: sessionRow.name,
      email: sessionRow.email,
      role: sessionRow.role,
    }
    // Kept so the session can be checked again later (#147). The hash, never the token.
    socket.data.sessionTokenHash = hashSessionToken(sessionToken)
    socket.data.sessionId = sessionRow.session_id
    return nextFunction()
  } catch (error) {
    logger.error('Socket session check failed:', error)
    return nextFunction(new Error(SESSION_CHECK_FAILED_MESSAGE))
  }
}

// Website visitors have no staff cookie. They send their widget session token in the handshake auth
// object (socket.io-client: io(url, { auth: { widgetSessionToken } })).
async function authenticateWidgetVisitor(socket, nextFunction) {
  const widgetSessionToken = socket.handshake.auth?.widgetSessionToken
  if (typeof widgetSessionToken !== 'string' || widgetSessionToken.length === 0) {
    return nextFunction(new Error(NOT_SIGNED_IN_MESSAGE))
  }

  const widgetSession = await findLiveWidgetSessionForToken(widgetSessionToken)
  if (!widgetSession || widgetSession.is_blocked) {
    return nextFunction(new Error(WIDGET_SESSION_ENDED_MESSAGE))
  }

  socket.data.widgetSession = widgetSession
  socket.data.widgetSessionToken = widgetSessionToken
  return nextFunction()
}

// True while the socket's session is still live: the same staff session with the same role, or a live widget
// session. Role changes and removals delete sessions, so a different role here also means "ended".
export async function isSocketSessionLive(socket) {
  if (socket.data.authenticatedUser) {
    const sessionRow = await findLiveSessionByTokenHash(pool, socket.data.sessionTokenHash)
    return Boolean(
      sessionRow && sessionRow.session_id === socket.data.sessionId && sessionRow.role === socket.data.authenticatedUser.role,
    )
  }
  if (socket.data.widgetSession) {
    const widgetSession = await findLiveWidgetSessionForToken(socket.data.widgetSessionToken)
    return Boolean(widgetSession && !widgetSession.is_blocked)
  }
  return false
}

// Keeps when each visitor's chat was last connected, for the email with a missed reply (#228): on connect, about every
// minute while connected, and on leaving. A failure only means that a reply may be emailed that was also seen.
async function rememberVisitorsSeen(widgetSessionIds) {
  if (widgetSessionIds.length === 0) {
    return
  }
  try {
    await markWidgetSessionsSeen(pool, { widgetSessionIds })
  } catch (error) {
    logger.warn('Saving when visitors were last seen failed:', error.message)
  }
}

// Checks every socket of this process once. A database error keeps the socket: the next check tries again.
async function recheckSocketSessions(socketServer) {
  const seenWidgetSessionIds = []
  for (const socket of socketServer.of('/').sockets.values()) {
    try {
      if (!(await isSocketSessionLive(socket))) {
        socket.disconnect(true)
      } else if (socket.data.widgetSession) {
        seenWidgetSessionIds.push(socket.data.widgetSession.id)
      }
    } catch (error) {
      logger.warn('Socket session recheck failed:', error.message)
      break
    }
  }
  await rememberVisitorsSeen(seenWidgetSessionIds)
}

// A visitor gets only the visitor view of messages, so it joins the visitor room, never the staff room.
// Before the first message there is no conversation: the publisher moves the socket when it is created (#167).
// If that happened between the handshake and this join, the move missed this socket, so the session is read again.
async function joinVisitorRooms(socket) {
  const { id: widgetSessionId, conversation_id: conversationId } = socket.data.widgetSession
  socket.join(buildWidgetSessionRoomName(widgetSessionId))
  if (conversationId) {
    socket.join(buildConversationVisitorRoomName(conversationId))
    return
  }
  try {
    const currentSession = await findLiveWidgetSessionForToken(socket.data.widgetSessionToken)
    if (currentSession?.conversation_id) {
      socket.join(buildConversationVisitorRoomName(currentSession.conversation_id))
    }
  } catch (error) {
    logger.warn('Reading the visitor session again failed:', error.message)
  }
}

// Attaches Socket.IO to the HTTP server. Only signed-in staff sessions can connect.
// adapter: shares events with other processes (realtimeCluster.js). Without it, only this process's sockets get them.
// presenceGraceMilliseconds, typingTimeoutMilliseconds: shorter in tests (#232).
// sessionCheckIntervalMilliseconds: how often live sockets are checked against their session (#147).
export function createSocketGateway(
  httpServer,
  { sessionCheckIntervalMilliseconds = SOCKET_SESSION_CHECK_INTERVAL_MILLISECONDS, adapter, presenceGraceMilliseconds, typingTimeoutMilliseconds } = {},
) {
  const socketServer = new SocketIoServer(httpServer, {
    ...(adapter ? { adapter } : {}),
    // Serve /socket.io without a trailing slash. Vercel's rewrite drops that slash when it proxies
    // the handshake, which made it 404. The match is by prefix, so /socket.io/ clients still work.
    addTrailingSlash: false,
    cors: {
      origin: environmentConfig.corsAllowedOrigins,
      credentials: true,
    },
    // `cors` only covers long-polling: browsers do not apply CORS to WebSocket upgrades, so the origin is checked here (#169).
    allowRequest: (request, callback) => {
      const isAllowed = isTrustedOrigin(request.headers.origin, environmentConfig.corsAllowedOrigins)
      callback(isAllowed ? null : ORIGIN_NOT_ALLOWED_MESSAGE, isAllowed)
    },
  })

  // Parses the Cookie header for the engine handshake request, so socket.request.cookies exists.
  socketServer.engine.use(cookieParser())
  socketServer.use(authenticateSocketConnection)
  const staffPresence = createStaffPresence(socketServer, { graceMilliseconds: presenceGraceMilliseconds })

  socketServer.on('connection', (socket) => {
    const connectionKind = socket.data.authenticatedUser ? 'staff' : 'visitor'
    recordSocketConnected(connectionKind)
    socket.data.joinBucket = createTokenBucket(CONVERSATION_JOIN_LIMIT)
    socket.on('disconnect', () => recordSocketDisconnected(connectionKind))
    if (socket.data.widgetSession) {
      joinVisitorRooms(socket)
      const widgetSessionIds = [socket.data.widgetSession.id]
      rememberVisitorsSeen(widgetSessionIds)
      // After a ping timeout the visitor was gone some time before, so the last saved moment stays.
      socket.on('disconnect', (reason) => reason !== 'ping timeout' && rememberVisitorsSeen(widgetSessionIds))
    }
    if (socket.data.authenticatedUser) {
      socket.join(buildBusinessRoomName(socket.data.authenticatedUser.businessId))
      socket.join(buildUserRoomName(socket.data.authenticatedUser.id))
      socket.join(buildSessionRoomName(socket.data.sessionId))
      staffPresence.addSocket(socket)
      registerAgentTyping(socket, { timeoutMilliseconds: typingTimeoutMilliseconds })
    }
    socket.on(CONVERSATION_JOIN_EVENT, (joinRequest, acknowledgeCallback) =>
      joinConversationRoom(socket, joinRequest, acknowledgeCallback),
    )
    socket.on(CONVERSATION_LEAVE_EVENT, (leaveRequest, acknowledgeCallback) =>
      leaveConversationRoom(socket, leaveRequest, acknowledgeCallback),
    )
  })

  let isRechecking = false
  const sessionCheckTimer = setInterval(async () => {
    if (isRechecking) return
    isRechecking = true
    try {
      await recheckSocketSessions(socketServer)
    } finally {
      isRechecking = false
    }
  }, sessionCheckIntervalMilliseconds)
  sessionCheckTimer.unref?.()
  const closeSocketServer = socketServer.close.bind(socketServer)
  socketServer.close = (callback) => {
    clearInterval(sessionCheckTimer)
    return closeSocketServer(callback)
  }

  return socketServer
}
