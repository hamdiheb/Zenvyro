import { Server as SocketIoServer } from 'socket.io'
import cookieParser from 'cookie-parser'
import { environmentConfig } from '../config/environmentConfig.js'
import { pool } from '../db/databasePool.js'
import { findLiveSessionByTokenHash } from '../repositories/sessionsRepository.js'
import { findConversationForBusiness } from '../repositories/conversationsRepository.js'
import { hashSessionToken } from '../services/sessionTokenService.js'
import { findLiveWidgetSessionForToken } from '../services/widgetSessionService.js'
import { isValidUuid } from '../utils/inputValidation.js'
import {
  CONVERSATION_JOIN_EVENT,
  CONVERSATION_LEAVE_EVENT,
} from './realtimeEventNames.js'
import {
  buildConversationRoomName,
  buildConversationVisitorRoomName,
  buildBusinessRoomName,
  buildUserRoomName,
} from './conversationRoomNames.js'
import { logger } from '../observability/logger.js'
import { recordSocketConnected, recordSocketDisconnected } from '../observability/metrics.js'

const NOT_SIGNED_IN_MESSAGE = 'You must be signed in.'
const SESSION_ENDED_MESSAGE = 'Your session has ended. Please sign in again.'
const SESSION_CHECK_FAILED_MESSAGE = 'Could not verify your session.'
const WIDGET_SESSION_ENDED_MESSAGE = 'Your chat session has ended. Start a new chat.'
const CONVERSATION_NOT_FOUND_MESSAGE = 'Conversation not found.'
const JOIN_FAILED_MESSAGE = 'Could not join the conversation.'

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
    // Visitors are placed in their own room on connect and may not join others, so they get the
    // same "not found" answer as any other conversation they cannot see.
    const conversationId = joinRequest?.conversationId
    if (!socket.data.authenticatedUser || !isValidUuid(conversationId)) {
      return acknowledgeRequest(acknowledgeCallback, { isSuccessful: false, error: CONVERSATION_NOT_FOUND_MESSAGE })
    }

    const conversationRow = await findConversationForBusiness(pool, {
      businessId: socket.data.authenticatedUser.businessId,
      conversationId,
    })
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
  if (!widgetSession) {
    return nextFunction(new Error(WIDGET_SESSION_ENDED_MESSAGE))
  }

  socket.data.widgetSession = widgetSession
  return nextFunction()
}

// Attaches Socket.IO to the HTTP server. Only signed-in staff sessions can connect.
export function createSocketGateway(httpServer) {
  const socketServer = new SocketIoServer(httpServer, {
    // Serve /socket.io without a trailing slash. Vercel's rewrite drops that slash when it proxies
    // the handshake, which made it 404. The match is by prefix, so /socket.io/ clients still work.
    addTrailingSlash: false,
    cors: {
      origin: environmentConfig.corsAllowedOrigins,
      credentials: true,
    },
  })

  // Parses the Cookie header for the engine handshake request, so socket.request.cookies exists.
  socketServer.engine.use(cookieParser())
  socketServer.use(authenticateSocketConnection)

  socketServer.on('connection', (socket) => {
    const connectionKind = socket.data.authenticatedUser ? 'staff' : 'visitor'
    recordSocketConnected(connectionKind)
    socket.on('disconnect', () => recordSocketDisconnected(connectionKind))
    if (socket.data.widgetSession) {
      // A visitor gets only the visitor view of messages, so it joins the visitor room, never the staff room.
      socket.join(buildConversationVisitorRoomName(socket.data.widgetSession.conversation_id))
    }
    if (socket.data.authenticatedUser) {
      socket.join(buildBusinessRoomName(socket.data.authenticatedUser.businessId))
      socket.join(buildUserRoomName(socket.data.authenticatedUser.id))
    }
    socket.on(CONVERSATION_JOIN_EVENT, (joinRequest, acknowledgeCallback) =>
      joinConversationRoom(socket, joinRequest, acknowledgeCallback),
    )
    socket.on(CONVERSATION_LEAVE_EVENT, (leaveRequest, acknowledgeCallback) =>
      leaveConversationRoom(socket, leaveRequest, acknowledgeCallback),
    )
  })

  return socketServer
}
