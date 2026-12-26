// One Socket.IO room per conversation for staff. Only staff sockets that passed the business check join it.
export function buildConversationRoomName(conversationId) {
  return `conversation:${conversationId}`
}

// One room per conversation for the website visitor. It gets the visitor view of each message, which has no
// sender ids. Staff never join it, and the visitor never joins the staff room.
export function buildConversationVisitorRoomName(conversationId) {
  return `conversation:${conversationId}:visitor`
}

// One room per widget session. The visitor's sockets join it on connect, so they can be moved into the conversation
// that their first message creates (#167).
export function buildWidgetSessionRoomName(widgetSessionId) {
  return `widget-session:${widgetSessionId}`
}

// One room per business. Every signed-in staff socket of that business joins it, so the inbox list
// hears about new and changed conversations. Website visitors never join it.
export function buildBusinessRoomName(businessId) {
  return `business:${businessId}`
}

// One room per staff member. Every socket of that signed-in user joins it, so results meant for one person
// (for example their draft's review, #42) reach all their tabs and no one else.
export function buildUserRoomName(userId) {
  return `user:${userId}`
}

// One room per staff login session. Signing out disconnects the sockets of that session only (#147).
export function buildSessionRoomName(sessionId) {
  return `session:${sessionId}`
}
