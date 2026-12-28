import { buildQueryString, requestJson } from './apiClient.js'

// Widget requests never send the staff cookie. The visitor proves who they are with the
// widget session token in the Authorization header.
const WIDGET_BASE_PATH = '/api/widget'

function buildWidgetAuthorizationHeaders(widgetSessionToken) {
  return { Authorization: `Bearer ${widgetSessionToken}` }
}

// The website this widget page is embedded in (#202): null when the page is opened directly, '' when embedded
// but the website cannot be read. location.ancestorOrigins cannot be changed by the host page; Firefox lacks it,
// so the referrer is the fallback there.
function readEmbedOrigin() {
  if (window.parent === window) {
    return null
  }
  const ancestorOrigin = window.location.ancestorOrigins?.[0]
  if (ancestorOrigin) {
    return ancestorOrigin
  }
  try {
    return document.referrer ? new URL(document.referrer).origin : ''
  } catch {
    return ''
  }
}

// What the chat shows before a session exists (#209, #208): { business: { name, privacyNoticeUrl }, widget: { brandColor,
// position, greeting, launcherText, replyTimeText, requireName, requireEmail, offlineMessage, showOnlineStatus,
// emailReplies, showHelpCenter, isOnline } }.
export function getWidgetSettings(widgetKey) {
  return requestJson(`${WIDGET_BASE_PATH}/settings${buildQueryString({ widgetKey, embedOrigin: readEmbedOrigin() })}`, {
    credentials: 'omit',
  })
}

// The help tab (#228): { articles: [{ id, title }] }, only what the business made public. The visitor's language is first.
export function listHelpArticles(widgetKey, searchText = '') {
  const query = buildQueryString({ widgetKey, embedOrigin: readEmbedOrigin(), 'q': searchText.trim() })
  return requestJson(`${WIDGET_BASE_PATH}/help-articles${query}`, { credentials: 'omit' })
}

// { article: { id, title, body } }
export function getHelpArticle(widgetKey, articleId) {
  const query = buildQueryString({ widgetKey, embedOrigin: readEmbedOrigin() })
  return requestJson(`${WIDGET_BASE_PATH}/help-articles/${articleId}${query}`, { credentials: 'omit' })
}

// userId and userHash are the website's signed customer id (#217). A wrong signature does not fail: the chat just
// starts unverified. The answer says which one it was (isIdentityVerified).
export function startWidgetSession({ widgetKey, name, email, userId, userHash }) {
  return requestJson(`${WIDGET_BASE_PATH}/sessions`, {
    method: 'POST',
    credentials: 'omit',
    body: { widgetKey, name, email, userId, userHash, embedOrigin: readEmbedOrigin() },
  })
}

export function getWidgetSession(widgetSessionToken) {
  return requestJson(`${WIDGET_BASE_PATH}/session`, {
    credentials: 'omit',
    headers: buildWidgetAuthorizationHeaders(widgetSessionToken),
  })
}

// The messages after a sequence number, oldest first: { messages, nextAfterSequence } (#193).
export function listWidgetMessagesAfterSequence(widgetSessionToken, afterSequence) {
  return requestJson(`${WIDGET_BASE_PATH}/messages${buildQueryString({ afterSequence })}`, {
    credentials: 'omit',
    headers: buildWidgetAuthorizationHeaders(widgetSessionToken),
  })
}

// clientMessageId is reused on retries, so the server saves the message once (see usePendingClientMessageId).
export function postWidgetMessage(widgetSessionToken, messageBody, clientMessageId = null) {
  return requestJson(`${WIDGET_BASE_PATH}/messages`, {
    method: 'POST',
    credentials: 'omit',
    headers: buildWidgetAuthorizationHeaders(widgetSessionToken),
    body: clientMessageId ? { body: messageBody, clientMessageId } : { body: messageBody },
  })
}

// The visitor's rating of a resolved conversation (#216). Returns { conversation: { status, isRated } }.
export function rateWidgetConversation(widgetSessionToken, { score, comment }) {
  return requestJson(`${WIDGET_BASE_PATH}/rating`, {
    method: 'POST',
    credentials: 'omit',
    headers: buildWidgetAuthorizationHeaders(widgetSessionToken),
    body: { score, comment },
  })
}
