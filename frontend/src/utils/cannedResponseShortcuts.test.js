import { describe, expect, it } from 'vitest'
import { findShortcutAtCaret, insertCannedResponse, matchCannedResponses } from './cannedResponseShortcuts.js'

describe('canned response shortcuts (#222)', () => {
  it.each([
    ['/', { start: 0, query: '' }],
    ['/ref', { start: 0, query: 'ref' }],
    ['Hello /ref', { start: 6, query: 'ref' }],
    ['Hello\n/ref', { start: 6, query: 'ref' }],
    ['/ref ', null],
    ['We are open 24/7', null],
    ['On 15/03/2027', null],
    ['https://example.test/a', null],
    ['', null],
  ])('reads %j', (text, expected) => {
    expect(findShortcutAtCaret(text, text.length)).toEqual(expected)
  })

  it('looks only at the text before the caret', () => {
    expect(findShortcutAtCaret('/ref thanks', 4)).toEqual({ start: 0, query: 'ref' })
    expect(findShortcutAtCaret('/ref thanks', 11)).toBeNull()
  })

  it('puts shortcuts that start with the query first', () => {
    const items = ['no-refund', 'hello', 'refund'].map((shortcutText) => ({ shortcutText }))
    expect(matchCannedResponses(items, 'REF').map((item) => item.shortcutText)).toEqual(['refund', 'no-refund'])
    expect(matchCannedResponses(items, '')).toHaveLength(3)
  })

  it('replaces only the shortcut', () => {
    expect(insertCannedResponse('Hi /ref thanks', { start: 3, caretPosition: 7, body: '30 days.' })).toEqual({
      text: 'Hi 30 days. thanks',
      caretPosition: 11,
    })
  })
})
