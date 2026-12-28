// The public shape of a conversation, shared by the staff REST API, the staff inbox events and the
// message service. Build it from a conversations row that has the customer and last-message columns joined in.

// The newest message, for the inbox preview. null when the conversation has no messages yet.
function toPublicLastMessage(conversationRow) {
  if (conversationRow.last_message_preview === null || conversationRow.last_message_preview === undefined) {
    return null
  }
  return {
    preview: conversationRow.last_message_preview,
    senderType: conversationRow.last_message_sender_type,
    createdAt: conversationRow.last_message_created_at,
  }
}

export function toPublicConversation(conversationRow) {
  return {
    id: conversationRow.id,
    customerId: conversationRow.customer_id,
    customerName: conversationRow.customer_name,
    customerEmail: conversationRow.customer_email,
    channel: conversationRow.channel,
    mode: conversationRow.mode,
    status: conversationRow.status,
    assignedAgentId: conversationRow.assigned_agent_id,
    teamId: conversationRow.team_id,
    labels: conversationRow.labels,
    origin: {
      status: conversationRow.origin_detection_status,
      countryCode: conversationRow.origin_country_code,
      countryName: conversationRow.origin_country_name,
      region: conversationRow.origin_region,
      flagImageUrl: conversationRow.origin_flag_image_url,
      languages: conversationRow.origin_languages,
      currencies: conversationRow.origin_currencies,
      detectedAt: conversationRow.origin_detected_at,
    },
    lastMessage: toPublicLastMessage(conversationRow),
    lastMessageAt: conversationRow.last_message_at,
    resolvedAt: conversationRow.resolved_at,
    escalatedAt: conversationRow.escalated_at,
    escalationReason: conversationRow.escalation_reason,
    // What the AI read in the customer's messages (#212): the intent, and the mood of the latest one. null without AI.
    category: conversationRow.category,
    sentiment: conversationRow.sentiment,
    // The AI's note for the agent who takes over (#213). null when there is none, or not yet.
    handoffSummary: conversationRow.handoff_summary,
    handoffSummaryAt: conversationRow.handoff_summary_at,
    // The visitor's latest rating (#216). csatScore is null until they rate.
    csatScore: conversationRow.csat_score,
    csatComment: conversationRow.csat_comment,
    csatRatedAt: conversationRow.csat_rated_at,
    // The website signed this customer's id when the chat started (#217). Only then is the id the customer's own.
    isCustomerVerified: conversationRow.is_customer_verified,
    customerExternalId: conversationRow.is_customer_verified ? conversationRow.customer_external_id : null,
    // A manager blocked this customer (#166): their chat is closed.
    isCustomerBlocked: conversationRow.customer_blocked_at !== null,
    modeChangedAt: conversationRow.mode_changed_at,
    createdAt: conversationRow.created_at,
    updatedAt: conversationRow.updated_at,
  }
}

// All that a visitor learns about the state of their conversation (#216), from its public shape. isRated: this
// resolution has its rating, so the chat does not ask again.
export function toVisitorConversationState(conversation) {
  const { status, resolvedAt, csatRatedAt } = conversation
  return { status, isRated: Boolean(resolvedAt && csatRatedAt) && new Date(csatRatedAt) >= new Date(resolvedAt) }
}
