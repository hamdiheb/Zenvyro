// The two shapes of a message that leave the server. Build them from a messages row, never from each other.
// Staff get senderId, so the inbox can label a message "You" or "Agent". The website visitor never gets it:
// the widget REST API hides sender ids too, and the visitor's socket must match it.

// Staff view: used for the inbox REST responses and for the staff room.
export function toStaffMessage(messageRow) {
  return {
    id: messageRow.id,
    conversationId: messageRow.conversation_id,
    senderType: messageRow.sender_type,
    senderId: messageRow.sender_id,
    body: messageRow.body,
    sequenceNumber: messageRow.sequence_number,
    createdAt: messageRow.created_at,
  }
}

// Visitor view: the same fields as the staff view, without senderId. Used for widget REST responses
// and for the visitor's room.
export function toVisitorMessage(messageRow) {
  return {
    id: messageRow.id,
    conversationId: messageRow.conversation_id,
    senderType: messageRow.sender_type,
    body: messageRow.body,
    sequenceNumber: messageRow.sequence_number,
    createdAt: messageRow.created_at,
  }
}
