import { t } from '../i18n/staffTexts.js'
import { expireStaffSession, getStaffSession } from './staffSession.js'

// Thin fetch wrapper. Staff requests send the HttpOnly session cookie (credentials: 'include').
// Every failed response becomes one ApiRequestError carrying the HTTP status and the server's message.
const UNAUTHORIZED_STATUS_CODE = 401

export class ApiRequestError extends Error {
  // englishMessage: as the server wrote it. message is what people read: the same in their language, when we have it.
  constructor(statusCode, englishMessage) {
    super(t(englishMessage))
    this.englishMessage = englishMessage
    this.name = 'ApiRequestError'
    this.statusCode = statusCode
  }
}

async function readResponseJson(response) {
  if (response.status === 204) {
    return null
  }
  const responseText = await response.text()
  if (!responseText) {
    return null
  }
  try {
    return JSON.parse(responseText)
  } catch {
    return null
  }
}

// signal: an optional AbortSignal. An aborted request rejects with the browser's AbortError (not an
// ApiRequestError), so callers can tell "cancelled on purpose" from a failure; see isAbortError.
/**
 * @param {string} path
 * @param {{ method?: string, body?: unknown, headers?: Record<string, string>, credentials?: RequestCredentials, signal?: AbortSignal }} [options]
 * @returns {Promise<any>}
 */
export async function requestJson(path, { method = 'GET', body, headers = {}, credentials = 'include', signal } = {}) {
  const requestHeaders = { Accept: 'application/json', ...headers }
  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json'
  }

  // Widget requests omit the cookie, so their 401s never concern the staff session.
  const staffSession = credentials === 'omit' ? null : getStaffSession()

  let response
  try {
    response = await fetch(path, {
      method,
      credentials,
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  } catch (error) {
    if (isAbortError(error)) {
      throw error
    }
    throw new ApiRequestError(0, 'Cannot reach the server. Check your connection and try again.')
  }

  const responseBody = await readResponseJson(response)
  if (response.status === UNAUTHORIZED_STATUS_CODE && staffSession) {
    // The session ended (#161): the person goes to the sign-in page, which says so. The promise never settles, so
    // the page being left does not also show its own error for each request that failed.
    expireStaffSession(staffSession)
    return new Promise(() => {})
  }
  if (!response.ok) {
    // Only show a plain-text error. Proxies (Vercel, Cloudflare) can answer with an object, which would read "[object Object]".
    const serverMessage = typeof responseBody?.error === 'string' ? responseBody.error : ''
    throw new ApiRequestError(response.status, serverMessage || 'Something went wrong. Please try again.')
  }
  return responseBody
}

export function buildQueryString(queryValues) {
  const searchParameters = new URLSearchParams()
  Object.entries(queryValues).forEach(([parameterName, parameterValue]) => {
    if (parameterValue !== null && parameterValue !== undefined && parameterValue !== '') {
      searchParameters.set(parameterName, String(parameterValue))
    }
  })
  const queryText = searchParameters.toString()
  return queryText ? `?${queryText}` : ''
}

export function isAbortError(error) {
  return error?.name === 'AbortError'
}
