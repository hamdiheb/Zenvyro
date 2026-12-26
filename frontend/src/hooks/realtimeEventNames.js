// Mirrors backend/src/realtime/realtimeEventNames.js.
export const CONVERSATION_JOIN_EVENT = 'conversation:join'
export const CONVERSATION_LEAVE_EVENT = 'conversation:leave'
export const MESSAGE_CREATED_EVENT = 'message:created'
export const NOTE_CREATED_EVENT = 'note:created'
export const CONVERSATION_CREATED_EVENT = 'conversation:created'
export const CONVERSATION_UPDATED_EVENT = 'conversation:updated'
export const CONVERSATION_DELETED_EVENT = 'conversation:deleted'
export const DRAFT_REVIEW_COMPLETED_EVENT = 'draft:review_completed'
export const DRAFT_REVIEW_FAILED_EVENT = 'draft:review_failed'
// To the visitor when their conversation changes: { conversationId, status, isRated } (#216).
export const VISITOR_CONVERSATION_STATE_EVENT = 'conversation:state'
// Sent to a conversation's staff and visitor rooms while the AI writes a reply: { conversationId, isTyping }.
export const CONVERSATION_AI_TYPING_EVENT = 'conversation:ai_typing'
