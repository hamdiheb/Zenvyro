// Event names shared by the gateway and the code that publishes realtime events.
// Clients send join and leave requests. The server sends message:created to a conversation's room,
// and conversation:created / conversation:updated to a business's room (staff only).
export const CONVERSATION_JOIN_EVENT = 'conversation:join'
export const CONVERSATION_LEAVE_EVENT = 'conversation:leave'
export const MESSAGE_CREATED_EVENT = 'message:created'
// An internal note (#221). Sent to the conversation's staff room only, never to the visitor.
export const NOTE_CREATED_EVENT = 'note:created'
export const CONVERSATION_CREATED_EVENT = 'conversation:created'
export const CONVERSATION_UPDATED_EVENT = 'conversation:updated'
// The visitor's side of conversation:updated (#216), to the visitor room: { conversationId, status, isRated }, no more.
export const VISITOR_CONVERSATION_STATE_EVENT = 'conversation:state'
// The conversation and its customer are gone (#193). Sent to the business's room, with the id only.
export const CONVERSATION_DELETED_EVENT = 'conversation:deleted'
// To all staff of the business (#236): { actionRequest }, new or after a step.
export const ACTION_REQUEST_CHANGED_EVENT = 'action_request:changed'
// A notice for staff (#224): { kind, conversationId, customerName }, see services/staffNotifications.js.
export const NOTIFICATION_EVENT = 'notification:created'
// Sent to one staff member's user room when they read a conversation in one of their tabs (#224).
export const CONVERSATION_READ_EVENT = 'conversation:read'
// Sent to one staff member's user room when the review of their draft revision is stored (#42).
export const DRAFT_REVIEW_COMPLETED_EVENT = 'draft:review_completed'
export const DRAFT_REVIEW_FAILED_EVENT = 'draft:review_failed'
// Sent to a conversation's staff room and its visitor room while the autopilot writes a reply (#44).
// Payload { conversationId, isTyping }. isTyping false comes when the reply is sent, discarded or escalated.
export const CONVERSATION_AI_TYPING_EVENT = 'conversation:ai_typing'
// Sent to a business's staff when someone opens or closes the staff app, and to each new staff socket (#232):
// { onlineUserIds }.
export const STAFF_PRESENCE_EVENT = 'staff:presence'
// Sent by a staff socket while its person writes a reply (#232): { conversationId, isTyping }.
export const STAFF_TYPING_EVENT = 'conversation:typing'
// The visitor's side of it: { conversationId, isTyping }, never who is typing.
export const AGENT_TYPING_EVENT = 'conversation:agent_typing'
