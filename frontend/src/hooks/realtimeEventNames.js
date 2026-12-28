// Mirrors backend/src/realtime/realtimeEventNames.js.
export const CONVERSATION_JOIN_EVENT = 'conversation:join'
export const CONVERSATION_LEAVE_EVENT = 'conversation:leave'
export const MESSAGE_CREATED_EVENT = 'message:created'
export const NOTE_CREATED_EVENT = 'note:created'
export const CONVERSATION_CREATED_EVENT = 'conversation:created'
export const CONVERSATION_UPDATED_EVENT = 'conversation:updated'
export const CONVERSATION_DELETED_EVENT = 'conversation:deleted'
// To the whole team (#236): { actionRequest }, new or after a step.
export const ACTION_REQUEST_CHANGED_EVENT = 'action_request:changed'
// To one staff member (#224): { kind, conversationId, customerName }. The kinds are in useStaffNotifications.jsx.
export const NOTIFICATION_CREATED_EVENT = 'notification:created'
// To the tabs of the person who read a conversation: { conversationId }.
export const CONVERSATION_READ_EVENT = 'conversation:read'
export const DRAFT_REVIEW_COMPLETED_EVENT = 'draft:review_completed'
export const DRAFT_REVIEW_FAILED_EVENT = 'draft:review_failed'
// To the visitor when their conversation changes: { conversationId, status, isRated } (#216).
export const VISITOR_CONVERSATION_STATE_EVENT = 'conversation:state'
// Sent to a conversation's staff and visitor rooms while the AI writes a reply: { conversationId, isTyping }.
export const CONVERSATION_AI_TYPING_EVENT = 'conversation:ai_typing'
// To the whole team when someone opens or closes the app: { onlineUserIds } (#232).
export const STAFF_PRESENCE_EVENT = 'staff:presence'
// Sent by the page while its person writes a reply, and what the visitor gets: { conversationId, isTyping } (#232).
export const STAFF_TYPING_EVENT = 'conversation:typing'
export const AGENT_TYPING_EVENT = 'conversation:agent_typing'
