// Applies live events to a loaded inbox list, with the same filters and order as GET /api/conversations (#193).

function readTime(dateText) {
  return Date.parse(dateText ?? '') || 0
}

function belongsInList(conversation, { view, status, labelId, assignedAgentId, teamId, activeFrom, activeTo, currentUserId }) {
  const lastMessageTime = readTime(conversation.lastMessageAt)
  if (
    (status && conversation.status !== status) ||
    (labelId && !conversation.labels?.some((label) => label.id === labelId)) ||
    (assignedAgentId && conversation.assignedAgentId !== assignedAgentId) ||
    (teamId && conversation.teamId !== teamId) ||
    (activeFrom && lastMessageTime < readTime(activeFrom)) ||
    (activeTo && lastMessageTime >= readTime(activeTo))
  ) {
    return false
  }
  if (view === 'mine') {
    return conversation.assignedAgentId === currentUserId
  }
  return view !== 'unassigned' || !conversation.assignedAgentId
}

function compareNewestFirst(first, second) {
  const timeDifference = readTime(second.lastMessageAt) - readTime(first.lastMessageAt)
  return timeDifference || (first.id < second.id ? 1 : -1)
}

export function removeConversation(conversations, conversationId) {
  return conversations.some((conversation) => conversation.id === conversationId)
    ? conversations.filter((conversation) => conversation.id !== conversationId)
    : conversations
}

// Adds, moves, replaces or removes one conversation. hasMore: older pages exist that are not loaded.
export function applyConversation(conversations, conversation, filters, hasMore) {
  const knownConversation = conversations.find((item) => item.id === conversation.id)
  if (knownConversation && readTime(conversation.updatedAt) < readTime(knownConversation.updatedAt)) {
    return conversations
  }
  // Only the server knows whether a conversation matches a search, so an unknown one waits for the next search (#223).
  if (filters.search && !knownConversation) {
    return conversations
  }
  const otherConversations = removeConversation(conversations, conversation.id)
  if (!belongsInList(conversation, filters)) {
    return otherConversations
  }
  const nextConversations = [...otherConversations, conversation].sort(compareNewestFirst)
  // Older than every loaded row: it belongs on a page that "Load more" will bring.
  const isBeyondLoadedPages = hasMore && !knownConversation && nextConversations[nextConversations.length - 1] === conversation
  return isBeyondLoadedPages ? conversations : nextConversations
}
