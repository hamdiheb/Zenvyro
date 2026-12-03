// A publisher for tests that records the events a service asks to publish, instead of sending them.
// Use it to check what was published, and that nothing was published when a transaction rolled back.
export function createRecordingRealtimePublisher() {
  const publishedEvents = []
  return {
    publishedEvents,
    publish(events) {
      publishedEvents.push(...events)
    },
  }
}
