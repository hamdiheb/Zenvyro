// Applies live events to a loaded inbox list, with the same filters and order as GET /api/conversations (#193).

function readTime(dateText) {
  return Date.parse(dateText ?? '') || 0
}

function belongsInList(conversation, { view, status, currentUserId }) {
  if (status && conversation.status !== status) {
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
  const otherConversations = removeConversation(conversations, conversation.id)
  if (!belongsInList(conversation, filters)) {
    return otherConversations
  }
  const nextConversations = [...otherConversations, conversation].sort(compareNewestFirst)
  // Older than every loaded row: it belongs on a page that "Load more" will bring.
  const isBeyondLoadedPages = hasMore && !knownConversation && nextConversations[nextConversations.length - 1] === conversation
  return isBeyondLoadedPages ? conversations : nextConversations
}
