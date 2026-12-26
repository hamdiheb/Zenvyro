import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ChatLauncherButton } from '../components/widget/ChatLauncherButton'
import { ChatRatingPrompt } from '../components/widget/ChatRatingPrompt'
import { ChatWindowHeader } from '../components/widget/ChatWindowHeader'
import { PreChatForm } from '../components/widget/PreChatForm'
import { formatActivityTime, formatDayLabel, formatEuropeanDate, formatEuropeanDateTime, formatRelativeTime, readGreeting } from '../utils/dateFormatting.js'
import catalan from './locales/ca.json'
import english from './locales/en.json'
import spanish from './locales/es.json'
import { getIntlLocale, i18n, pickLanguage } from './index.js'

// The languages of the app (#220): the same keys in every language, the widget in each, and one way to write dates.

function listKeys(tree, prefix = '') {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'object' ? listKeys(value, `${prefix}${key}.`) : [`${prefix}${key}`],
  )
}
function readValue(tree, key) {
  return key.split('.').reduce((node, part) => node[part], tree)
}
const placeholdersOf = (text) => [...text.matchAll(/{{\s*(\w+)\s*}}|<\/?(\w+)>/g)].map((match) => match[1] ?? `<${match[2]}>`).sort()

afterEach(async () => {
  cleanup()
  await act(() => i18n.changeLanguage('en'))
})

describe('the texts', () => {
  it.each([['es', spanish], ['ca', catalan]])('has every key of English in %s, and no other key', (_name, texts) => {
    expect(listKeys(texts).sort()).toEqual(listKeys(english).sort())
  })

  it.each([['es', spanish], ['ca', catalan]])('keeps the placeholders and tags of every English text in %s', (_name, texts) => {
    for (const key of listKeys(english)) {
      expect(placeholdersOf(readValue(texts, key)), key).toEqual(placeholdersOf(readValue(english, key)))
    }
  })

  it('has no empty text', () => {
    for (const texts of [english, spanish, catalan]) {
      for (const key of listKeys(texts)) {
        expect(readValue(texts, key).trim(), key).not.toBe('')
      }
    }
  })

  it.each([
    [['es-ES', 'en'], 'es'],
    [['ca'], 'ca'],
    [['fr-FR', 'ca-ES'], 'ca'],
    [['EN_gb'], 'en'],
    [['fr', 'de'], 'en'],
    [[null, undefined, '', 42], 'en'],
    [[], 'en'],
  ])('picks the language from %j', (candidates, expected) => {
    expect(pickLanguage(candidates)).toBe(expected)
  })
})

describe('the widget in another language', () => {
  it('speaks Spanish, Catalan and English', async () => {
    const settings = { isOnline: true, showOnlineStatus: true, replyTimeText: null }
    const { unmount } = render(<ChatWindowHeader businessName="Tienda" onMinimize={() => {}} settings={settings} />)
    expect(screen.getByRole('button', { name: 'Minimize chat' })).toBeTruthy()
    unmount()
    await act(() => i18n.changeLanguage('es'))
    render(<ChatWindowHeader businessName="Tienda" onMinimize={() => {}} settings={settings} />)
    expect(screen.getByRole('button', { name: 'Minimizar el chat' })).toBeTruthy()
    cleanup()
    await act(() => i18n.changeLanguage('ca'))
    render(<ChatWindowHeader businessName="Botiga" onMinimize={() => {}} settings={settings} />)
    expect(screen.getByRole('button', { name: 'Minimitza el xat' })).toBeTruthy()
  })

  it('translates the form, with the privacy notice as a link in the sentence', async () => {
    await act(() => i18n.changeLanguage('es'))
    render(<PreChatForm businessName="Tienda" settings={{ privacyNoticeUrl: 'https://tienda.example/privacidad' }} onStart={() => {}} isStarting={false} />)
    expect(screen.getByRole('heading', { name: '¡Hola! 👋' })).toBeTruthy()
    expect(screen.getByText(/Cuéntale a Tienda quién eres/)).toBeTruthy()
    expect(screen.getByLabelText('Nombre (opcional)')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Empezar el chat' })).toBeTruthy()
    const link = screen.getByRole('link', { name: 'aviso de privacidad' })
    expect(link.getAttribute('href')).toBe('https://tienda.example/privacidad')
    expect(screen.getByText(/Las respuestas pueden estar escritas por una IA\./)).toBeTruthy()
  })

  it('translates the launcher, and the star labels with their count', async () => {
    await act(() => i18n.changeLanguage('ca'))
    render(<><ChatLauncherButton isOpen={false} onToggle={() => {}} text="Necessites ajuda?" /><ChatRatingPrompt onRate={() => {}} /></>)
    expect(screen.getByRole('button', { name: 'Obre el xat: Necessites ajuda?' })).toBeTruthy()
    expect(screen.getByText('Com ha anat aquest xat?')).toBeTruthy()
    expect(screen.getByText('1 estrella')).toBeTruthy()
    expect(screen.getByText('5 estrelles')).toBeTruthy()
  })
})

describe('dates', () => {
  const when = new Date(2027, 2, 15, 14, 5)

  it('writes numbers as DD/MM/YYYY and 24 hours in every language', async () => {
    for (const language of ['en', 'es', 'ca']) {
      await act(() => i18n.changeLanguage(language))
      expect(formatEuropeanDate(when)).toBe('15/03/2027')
      expect(formatEuropeanDateTime(when)).toBe('15/03/2027 14:05')
      expect(formatActivityTime(new Date(2020, 0, 2, 9, 30))).toBe('02/01/2020 09:30')
      expect(formatRelativeTime(new Date(2020, 0, 2).getTime(), new Date(2027, 2, 15).getTime())).toBe('02/01/2020')
    }
  })

  it('uses the language for the words: relative times, day labels, greetings', async () => {
    const now = new Date(2027, 2, 15, 12, 0).getTime()
    const minutes = (count) => now - count * 60_000
    expect(formatRelativeTime(now - 5_000, now)).toBe('now')
    expect(formatRelativeTime(minutes(5), now)).toBe('5m ago')
    expect(formatDayLabel(now, now)).toBe('Today')
    await act(() => i18n.changeLanguage('es'))
    expect(formatRelativeTime(now - 5_000, now)).toBe('ahora')
    expect(formatRelativeTime(minutes(5), now)).toBe('hace 5 min')
    expect(formatRelativeTime(minutes(180), now)).toBe('hace 3 h')
    expect(formatDayLabel(now - 86_400_000, now)).toBe('Ayer')
    expect(formatDayLabel(new Date(2027, 2, 1).getTime(), now)).toMatch(/lunes,? 1 de marzo/)
    expect(readGreeting(new Date(2027, 2, 15, 9))).toBe('Buenos días')
    await act(() => i18n.changeLanguage('ca'))
    expect(formatRelativeTime(minutes(5), now)).toBe('fa 5 min')
    expect(formatDayLabel(now, now)).toBe('Avui')
    expect(formatDayLabel(new Date(2027, 2, 1).getTime(), now)).toMatch(/dilluns,? 1 de març/)
    expect(getIntlLocale()).toBe('ca-ES')
  })
})
