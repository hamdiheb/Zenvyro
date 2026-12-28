import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PreChatForm } from './PreChatForm.jsx'

afterEach(cleanup)

const renderForm = (settings = {}, onStart = () => {}) =>
  render(<PreChatForm businessName="Shop" settings={settings} onStart={onStart} />)
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Start chat' }))

describe('what the chat form says before the visitor writes (#209)', () => {
  it('says that AI may answer, and links the privacy notice in a new tab', () => {
    renderForm({ privacyNoticeUrl: 'https://shop.example/privacy' })
    expect(screen.getByText(/Replies may be written by AI/)).toBeTruthy()
    const link = screen.getByRole('link', { name: 'privacy notice' })
    expect(link.getAttribute('href')).toBe('https://shop.example/privacy')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
  })

  it.each([['the business has none', null], ['the address is not https', 'javascript:alert(1)'], ['nothing is known', undefined]])(
    'shows no link, but still the form, when %s',
    (_situation, privacyNoticeUrl) => {
      renderForm({ privacyNoticeUrl })
      expect(screen.queryByRole('link')).toBeNull()
      expect(screen.getByText(/Replies may be written by AI/)).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Start chat' })).toBeTruthy()
    },
  )
})

describe('required fields of the business (#208)', () => {
  it('lets the visitor skip when nothing is required', () => {
    const onStart = vi.fn()
    renderForm({}, onStart)
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(onStart).toHaveBeenCalledWith({})
    expect(screen.getByLabelText('Name (optional)')).toBeTruthy()
  })

  it('asks for the name and the email, and does not offer to skip', () => {
    const onStart = vi.fn()
    renderForm({ requireName: true, requireEmail: true }, onStart)
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull()

    submit()
    expect(screen.getByText('Enter your name.')).toBeTruthy()
    expect(screen.getByText('Enter your email.')).toBeTruthy()
    expect(onStart).not.toHaveBeenCalled()

    type('Name', 'Riley')
    type('Email', 'not-an-email')
    submit()
    expect(screen.getByText('Enter a valid email.')).toBeTruthy()

    type('Email', 'riley@example.test')
    submit()
    expect(onStart).toHaveBeenCalledWith({ name: 'Riley', email: 'riley@example.test' })
  })

  it('requires only what is chosen', () => {
    const onStart = vi.fn()
    renderForm({ requireEmail: true }, onStart)
    type('Email', 'riley@example.test')
    submit()
    expect(onStart).toHaveBeenCalledWith({ name: '', email: 'riley@example.test' })
  })

  it('says it when nobody is there', () => {
    renderForm({ offlineMessage: 'We are away.' })
    expect(screen.getByRole('status').textContent).toBe('We are away.')
  })
})
