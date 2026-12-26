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
    modeChangedAt: conversationRow.mode_changed_at,
    createdAt: conversationRow.created_at,
    updatedAt: conversationRow.updated_at,
  }
}
