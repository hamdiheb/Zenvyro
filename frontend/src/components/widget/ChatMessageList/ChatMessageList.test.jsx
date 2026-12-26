import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ChatMessageList } from './ChatMessageList.jsx'

// #167: the visitor is welcomed as soon as the chat opens, before any conversation exists.

const WELCOME = 'Hi! Welcome to Shop. How can we help you today?'

afterEach(cleanup)

describe('ChatMessageList', () => {
  it('welcomes the visitor as the business when there are no messages', () => {
    render(<ChatMessageList messages={[]} businessName="Shop" welcomeText={WELCOME} />)
    expect(screen.getByText(WELCOME)).toBeTruthy()
    expect(screen.getByText('Shop')).toBeTruthy()
    expect(screen.getByText(WELCOME).hasAttribute('title')).toBe(false)
  })

  it('keeps the welcome above the messages', () => {
    const message = { id: '1', senderType: 'customer', body: 'Do you ship to Spain?', createdAt: '2027-03-15T10:00:00Z' }
    render(<ChatMessageList messages={[message]} businessName="Shop" welcomeText={WELCOME} />)
    const position = screen.getByText(WELCOME).compareDocumentPosition(screen.getByText(message.body))
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})
