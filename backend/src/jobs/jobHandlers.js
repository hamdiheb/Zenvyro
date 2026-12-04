// The queues this application runs, by queue name. Each entry is a queue definition (see jobWorker.js):
// { handle, concurrency, perBusinessConcurrency, timeoutMilliseconds, retryBaseDelayMilliseconds,
//   retryMaximumDelayMilliseconds }.
//
// Empty for now: the queue is the base the async features build on. Planned queues (review §18.3):
// draft_review (#42), autopilot_reply (#44), handoff_summary, geo_enrichment (#55) and the cleanup jobs (#56).
// A worker only claims jobs of the queues listed here; jobs of other queues wait for a worker that has them.
export const jobHandlers = {}
