import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getHelpArticle, listHelpArticles } from '../../../api/widgetApi.js'
import { buildTranscriptText, downloadTranscript } from '../../../utils/chatTranscript.js'
import { ChatWindow } from './ChatWindow.jsx'

// #228: the help tab, and the visitor's own copy of the chat.

vi.mock('../../../api/widgetApi.js', () => ({ listHelpArticles: vi.fn(), getHelpArticle: vi.fn() }))
vi.mock('../../../utils/chatTranscript.js', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  downloadTranscript: vi.fn(),
}))

const message = (sequenceNumber, senderType, body) => ({
  id: `message-${sequenceNumber}`,
  sequenceNumber,
  senderType,
  body,
  createdAt: new Date(2026, 11, 28, 9, sequenceNumber).toISOString(),
})
const MESSAGES = [message(1, 'customer', 'Do you have blue?'), message(2, 'ai', 'Yes.'), message(3, 'agent', 'And red.')]
const loadAllMessages = vi.fn()
const chat = {
  phase: 'ready',
  messages: MESSAGES,
  isTyping: false,
  isReconnecting: false,
  errorMessage: '',
  isResolved: false,
  isRated: false,
  sendMessage: vi.fn(),
  rateChat: vi.fn(),
  startChat: vi.fn(),
  loadAllMessages,
}
const windowWith = (chatChanges = {}, settings = {}) => (
  <ChatWindow
    widgetKey="wk_test"
    businessName="Shop"
    chat={{ ...chat, ...chatChanges }}
    settings={{ isOnline: true, showHelpCenter: true, ...settings }}
    onMinimize={() => {}}
  />
)

beforeEach(() => {
  listHelpArticles.mockResolvedValue({ articles: [{ id: 'article-1', title: 'Returns' }] })
  getHelpArticle.mockResolvedValue({ article: { id: 'article-1', title: 'Returns', body: 'Thirty days.' } })
  loadAllMessages.mockResolvedValue(MESSAGES)
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('the help tab', () => {
  it('lists the articles, opens one and goes back', async () => {
    render(windowWith())
    fireEvent.click(screen.getByRole('button', { name: 'Help' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Returns' }))
    expect(await screen.findByText('Thirty days.')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Returns' }))
    fireEvent.click(screen.getByRole('button', { name: 'All articles' }))
    expect(await screen.findByRole('button', { name: 'Returns' })).toBeTruthy()
  })

  it('searches, and says when nothing matches', async () => {
    render(windowWith())
    fireEvent.click(screen.getByRole('button', { name: 'Help' }))
    await screen.findByRole('button', { name: 'Returns' })
    listHelpArticles.mockResolvedValue({ articles: [] })
    fireEvent.change(screen.getByLabelText('Search for help'), { target: { value: 'zebra' } })
    expect(await screen.findByText('No article matches your search.')).toBeTruthy()
    expect(listHelpArticles).toHaveBeenLastCalledWith('wk_test', 'zebra')
  })

  it('keeps a half-written message, and shows that an answer came', async () => {
    const { rerender } = render(windowWith())
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Half a quest' } })
    fireEvent.click(screen.getByRole('button', { name: 'Help' }))
    await screen.findByRole('button', { name: 'Returns' })
    expect(screen.queryByText('New message')).toBeNull()
    rerender(windowWith({ messages: [...MESSAGES, message(4, 'agent', 'Hello?')] }))
    fireEvent.click(screen.getByRole('button', { name: /Chat.*New message/ }))
    expect(/** @type {HTMLTextAreaElement} */ (screen.getByLabelText('Message')).value).toBe('Half a quest')
    expect(screen.queryByText('New message')).toBeNull()
  })

  it('is not there while the business has it off', () => {
    render(windowWith({}, { showHelpCenter: false }))
    expect(screen.queryByRole('button', { name: 'Help' })).toBeNull()
    expect(screen.getByText('Chat')).toBeTruthy()
  })
})

describe('the copy of the chat', () => {
  it('downloads every message, not only the ones on screen', async () => {
    render(windowWith({ messages: MESSAGES.slice(2) }))
    fireEvent.click(screen.getByRole('button', { name: 'Download this chat' }))
    await waitFor(() => expect(downloadTranscript).toHaveBeenCalledWith({ businessName: 'Shop', messages: MESSAGES }))
  })

  it('downloads nothing when the messages cannot be loaded', async () => {
    loadAllMessages.mockResolvedValue(null)
    render(windowWith())
    const button = /** @type {HTMLButtonElement} */ (screen.getByRole('button', { name: 'Download this chat' }))
    fireEvent.click(button)
    await waitFor(() => expect(button.disabled).toBe(false))
    expect(downloadTranscript).not.toHaveBeenCalled()
  })

  it('is offered once there is something to download', () => {
    render(windowWith({ messages: [] }))
    expect(screen.queryByRole('button', { name: 'Download this chat' })).toBeNull()
  })

  it('says who wrote what and when', () => {
    expect(buildTranscriptText({ businessName: 'Shop', messages: MESSAGES })).toBe(
      [
        'Chat with Shop',
        '[28/12/2026 09:01] You:\nDo you have blue?',
        '[28/12/2026 09:02] Shop (AI):\nYes.',
        '[28/12/2026 09:03] Shop:\nAnd red.\n',
      ].join('\n\n'),
    )
  })
})
