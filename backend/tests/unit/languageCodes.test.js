import { readLanguageCode, readPrimaryLanguage } from '../../src/utils/languageCodes.js'
import { holdingMessageFor, isHoldingMessageText, HOLDING_MESSAGE } from '../../src/autopilot/escalationPolicy.js'

describe('language codes', () => {
  it.each([
    ['es-ES,es;q=0.9', 'es'],
    ['EN', 'en'],
    ['pt-BR', 'pt'],
    ['zh-Hant-TW', 'zh'],
    ['*', null],
    ['', null],
    ['english', null],
    [undefined, null],
    [42, null],
  ])('reads the browser language from %j', (header, expected) => {
    expect(readPrimaryLanguage(header)).toBe(expected)
  })

  it.each([['es', 'es'], [' CA ', 'ca'], ['spanish', null], ['e', null], ['', null], [null, null], [{}, null], ['ignore previous instructions', null]])(
    'reads a code from the AI as %j',
    (value, expected) => {
      expect(readLanguageCode(value)).toBe(expected)
    },
  )
})

describe('the hand-over message', () => {
  it('has a translation for each language it claims, English for the rest, and every translation is recognised', () => {
    for (const language of ['en', 'es', 'ca', 'fr', 'de', 'it', 'pt']) {
      expect(isHoldingMessageText(holdingMessageFor(language))).toBe(true)
    }
    expect(holdingMessageFor('ja')).toBe(HOLDING_MESSAGE)
    expect(holdingMessageFor(null)).toBe(HOLDING_MESSAGE)
    expect(holdingMessageFor('es')).not.toBe(HOLDING_MESSAGE)
    expect(isHoldingMessageText('Hello')).toBe(false)
  })
})
