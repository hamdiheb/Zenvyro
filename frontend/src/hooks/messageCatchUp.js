// Catching up after a dropped connection (#193). Messages in a conversation are numbered 1, 2, 3 by the server, so
// a client can ask for everything after the last number it has.

const RETRY_DELAYS_MILLISECONDS = [1_000, 3_000]

// The last number before a gap. A live message can arrive before the missed ones are loaded, so the highest number
// on screen is not enough.
export function lastSequenceWithoutGap(messages) {
  let lastSequence = messages[0]?.sequenceNumber ?? 0
  for (const message of messages) {
    if (message.sequenceNumber > lastSequence + 1) {
      break
    }
    lastSequence = message.sequenceNumber
  }
  return lastSequence
}

// The server is often still starting when the connection comes back, so a failed request is tried again. An answer
// below 500 (signed out, not found) would only repeat.
async function requestWithRetries(request, retryDelays = RETRY_DELAYS_MILLISECONDS) {
  try {
    return await request()
  } catch (error) {
    if (retryDelays.length === 0 || (error.statusCode >= 400 && error.statusCode < 500)) {
      throw error
    }
    await new Promise((resolve) => setTimeout(resolve, retryDelays[0]))
    return requestWithRetries(request, retryDelays.slice(1))
  }
}

// fetchPage(afterSequence) answers { messages, nextAfterSequence }. Returns every message missing from messages.
export async function fetchMissedMessages(fetchPage, messages) {
  const missedMessages = []
  let afterSequence = lastSequenceWithoutGap(messages)
  while (afterSequence !== null) {
    const requestedSequence = afterSequence
    const page = await requestWithRetries(() => fetchPage(requestedSequence))
    missedMessages.push(...page.messages)
    afterSequence = page.nextAfterSequence
  }
  return missedMessages
}
