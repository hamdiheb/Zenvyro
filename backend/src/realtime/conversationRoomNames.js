// One Socket.IO room per conversation for staff. Only staff sockets that passed the business check join it.
export function buildConversationRoomName(conversationId) {
  return `conversation:${conversationId}`
}

// One room per conversation for the website visitor. It gets the visitor view of each message, which has no
// sender ids. Staff never join it, and the visitor never joins the staff room.
export function buildConversationVisitorRoomName(conversationId) {
  return `conversation:${conversationId}:visitor`
}

// One room per business. Every signed-in staff socket of that business joins it, so the inbox list
// hears about new and changed conversations. Website visitors never join it.
export function buildBusinessRoomName(businessId) {
  return `business:${businessId}`
}
