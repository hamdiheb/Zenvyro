// One chronological list of a conversation's messages and internal notes (#221), each entry marked with its kind.
// While older messages are still to be loaded, notes older than the oldest loaded message are left out: shown now,
// they would sit at the top as if nothing had been said between them and that message.
export function buildThreadTimeline(messages, notes, { hasOlderMessages }) {
  const oldestMessageTime = messages.length > 0 ? new Date(messages[0].createdAt).getTime() : 0
  const visibleNotes = hasOlderMessages
    ? notes.filter((note) => new Date(note.createdAt).getTime() >= oldestMessageTime)
    : notes
  return [
    ...messages.map((message) => ({ ...message, kind: 'message' })),
    ...visibleNotes.map((note) => ({ ...note, kind: 'note' })),
  ].sort((firstEntry, secondEntry) => new Date(firstEntry.createdAt).getTime() - new Date(secondEntry.createdAt).getTime())
}
