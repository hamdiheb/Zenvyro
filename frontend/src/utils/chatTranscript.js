import { i18n } from '../i18n/index.js'
import { formatEuropeanDate, formatEuropeanDateTime } from './dateFormatting.js'

// The visitor's own copy of the chat (#228), made in their browser. It is a download and not an email: nobody checked the
// address they typed, and a whole conversation must not reach the wrong person.
function describeSender(senderType, businessName) {
  if (senderType === 'customer') {
    return i18n.t('widget.transcript.you')
  }
  return senderType === 'ai' ? `${businessName} (${i18n.t('widget.messages.aiTag')})` : businessName
}

export function buildTranscriptText({ businessName, messages }) {
  const entries = messages.map(
    (message) => `[${formatEuropeanDateTime(message.createdAt)}] ${describeSender(message.senderType, businessName)}:\n${message.body}`,
  )
  return `${[i18n.t('widget.chatWith', { businessName }), ...entries].join('\n\n')}\n`
}

export function downloadTranscript({ businessName, messages }) {
  const file = new Blob([buildTranscriptText({ businessName, messages })], { type: 'text/plain;charset=utf-8' })
  const fileAddress = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = fileAddress
  link.download = `chat-${formatEuropeanDate(new Date()).replaceAll('/', '-')}.txt`
  link.click()
  // Some browsers start reading the file only after this turn.
  setTimeout(() => URL.revokeObjectURL(fileAddress), 10_000)
}
