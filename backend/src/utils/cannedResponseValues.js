import { MESSAGE_BODY_MAXIMUM_LENGTH } from './conversationValues.js'

// Letters of any language, digits, hyphen and underscore. No spaces: the composer ends the shortcut at a space.
export const CANNED_RESPONSE_SHORTCUT_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,39}$/u
// The text becomes a message, so it can never be longer than one.
export const CANNED_RESPONSE_BODY_MAXIMUM_LENGTH = MESSAGE_BODY_MAXIMUM_LENGTH

// "/Refund" and "refund" are the same shortcut. NFC makes an accented letter one character, however it was typed.
export function normalizeShortcutText(text) {
  return text.trim().replace(/^\//, '').normalize('NFC').toLowerCase()
}
