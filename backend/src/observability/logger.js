import { trace } from '@opentelemetry/api'

// The app's one logger.
//
// LOG_FORMAT=json (set in production): one JSON object per line on stdout, with the active trace and span id,
// so Grafana Alloy ships it to Loki and a log line links to its trace in Tempo.
// Otherwise (development, tests): the call goes straight to console, exactly as before, so local output stays
// readable and tests that spy on console keep working.
//
//   logger.error(message, ...details)   details: Error objects, strings or plain objects
//   logger.warn / logger.info / logger.log (same as info)
//   logger.event(level, fields)         a structured record; fields.message is the message
//
// Errors are written with describeError, which leaves out pg's `detail` (it can contain row values such as
// email addresses). Never pass request bodies, cookies, tokens or message text to the logger.

const LEVEL_TO_CONSOLE_METHOD = { error: 'error', warn: 'warn', info: 'log' }

function isJsonFormat() {
  return process.env.LOG_FORMAT === 'json'
}

// Keeps the stack and the PostgreSQL fields that identify a failure (code, constraint, table, column).
export function describeError(error) {
  if (!(error instanceof Error)) {
    return { message: String(error) }
  }
  const errorDescription = {
    name: error.name,
    message: error.message,
    stack: error.stack,
  }
  for (const fieldName of ['code', 'constraint', 'table', 'column']) {
    if (error[fieldName] !== undefined) {
      errorDescription[fieldName] = error[fieldName]
    }
  }
  if (error.cause !== undefined) {
    errorDescription.cause = describeError(error.cause)
  }
  return errorDescription
}

function traceFields() {
  const spanContext = trace.getActiveSpan()?.spanContext()
  if (!spanContext || !trace.isSpanContextValid(spanContext)) {
    return {}
  }
  return { trace_id: spanContext.traceId, span_id: spanContext.spanId }
}

function writeJsonLine(level, fields) {
  const record = { time: new Date().toISOString(), level, ...traceFields(), ...fields }
  process.stdout.write(`${JSON.stringify(record)}\n`)
}

function write(level, message, details) {
  if (!isJsonFormat()) {
    console[LEVEL_TO_CONSOLE_METHOD[level]](message, ...details)
    return
  }
  const fields = { message: String(message) }
  const extraTexts = []
  for (const detail of details) {
    if (detail instanceof Error) {
      fields.error = describeError(detail)
    } else if (detail !== null && typeof detail === 'object') {
      Object.assign(fields, detail)
    } else if (detail !== undefined) {
      extraTexts.push(String(detail))
    }
  }
  if (extraTexts.length > 0) {
    fields.message = `${fields.message} ${extraTexts.join(' ')}`
  }
  writeJsonLine(level, fields)
}

export const logger = {
  error: (message, ...details) => write('error', message, details),
  warn: (message, ...details) => write('warn', message, details),
  info: (message, ...details) => write('info', message, details),
  log: (message, ...details) => write('info', message, details),
  event(level, fields) {
    if (isJsonFormat()) {
      writeJsonLine(level, fields)
    } else {
      console[LEVEL_TO_CONSOLE_METHOD[level]](JSON.stringify({ level, ...fields }))
    }
  },
}
