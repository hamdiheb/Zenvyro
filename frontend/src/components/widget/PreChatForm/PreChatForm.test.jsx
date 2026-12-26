import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getWidgetSettings } from '../../../api/widgetApi.js'
import { PreChatForm } from './PreChatForm.jsx'

vi.mock('../../../api/widgetApi.js', () => ({ getWidgetSettings: vi.fn() }))

afterEach(cleanup)

const renderForm = () => render(<PreChatForm widgetKey="wk_test" businessName="Shop" onStart={() => {}} />)
const answerWith = (privacyNoticeUrl) => getWidgetSettings.mockResolvedValue({ business: { name: 'Shop', privacyNoticeUrl } })
const letTheAnswerArrive = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('what the chat form says before the visitor writes (#209)', () => {
  it('says that AI may answer, and links the privacy notice in a new tab', async () => {
    answerWith('https://shop.example/privacy')
    renderForm()
    expect(screen.getByText(/Replies may be written by AI/)).toBeTruthy()
    const link = await screen.findByRole('link', { name: 'privacy notice' })
    expect(link.getAttribute('href')).toBe('https://shop.example/privacy')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
  })

  it.each([
    ['the business has none', () => answerWith(null)],
    ['the address is not https', () => answerWith('javascript:alert(1)')],
    ['the settings cannot be read', () => getWidgetSettings.mockRejectedValue(new Error('offline'))],
  ])('shows no link, but still the form, when %s', async (situation, arrange) => {
    arrange()
    renderForm()
    await letTheAnswerArrive()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText(/Replies may be written by AI/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Start chat' })).toBeTruthy()
  })
})
