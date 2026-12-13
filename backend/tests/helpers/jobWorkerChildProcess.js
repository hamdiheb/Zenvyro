// A real worker process for jobs.test.js to kill with SIGKILL. It serves one queue whose handler announces
// the job on stdout and then never finishes, so the test can kill it in the middle of a job.
// Usage: node jobWorkerChildProcess.js <queueName> <timeoutMilliseconds>
import './testEnvironment.js'

// The parent holds our stdin open. When the parent dies (a test run aborted before it killed us), stdin
// closes and we exit, so no orphan worker keeps claiming the test queue's jobs.
process.stdin.on('close', () => process.exit(0))
process.stdin.resume()

const [queueName, timeoutMilliseconds] = process.argv.slice(2)
const { pool } = await import('../../src/db/databasePool.js')
const { environmentConfig } = await import('../../src/config/environmentConfig.js')
const { createJobWorker } = await import('../../src/jobs/jobWorker.js')

const worker = createJobWorker({
  pool,
  connectionString: environmentConfig.databaseUrl,
  workerId: 'doomed-child-worker',
  pollIntervalMilliseconds: 50,
  // This worker is killed before its timeout, so the lease may end with the timeout and keep the test short.
  leaseGraceMilliseconds: 0,
  handlers: {
    [queueName]: {
      timeoutMilliseconds: Number(timeoutMilliseconds),
      handle: (job) => {
        process.stdout.write(`started ${job.id}\n`)
        return new Promise(() => {})
      },
    },
  },
  logger: { log() {}, warn() {}, error() {} },
})

await worker.start()
