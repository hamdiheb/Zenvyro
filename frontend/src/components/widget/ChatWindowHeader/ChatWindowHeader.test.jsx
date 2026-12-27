import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ChatWindowHeader } from './ChatWindowHeader.jsx'

afterEach(cleanup)

const header = (settings) =>
  render(<ChatWindowHeader businessName="Shop" onMinimize={() => {}} settings={{ showOnlineStatus: true, isOnline: true, replyTimeText: null, ...settings }} />)
const hasOnlineDot = (container) => Boolean(container.querySelector('[class*="onlineDot"]'))

describe('what the chat header promises (#208)', () => {
  it('promises nothing the business did not write', () => {
    const { container } = header({})
    expect(screen.queryByText(/reply/i)).toBeNull()
    expect(hasOnlineDot(container)).toBe(true)
  })

  it('shows the reply time of the business while the team is online', () => {
    header({ replyTimeText: 'We reply within the hour' })
    expect(screen.getByText('We reply within the hour')).toBeTruthy()
  })

  it('shows no online dot, and says so, while nobody is there', () => {
    const { container } = header({ isOnline: false, replyTimeText: 'We reply within the hour' })
    expect(hasOnlineDot(container)).toBe(false)
    expect(screen.getByText('We are offline right now')).toBeTruthy()
    expect(screen.queryByText('We reply within the hour')).toBeNull()
  })

  it('shows no dot when the business turned it off', () => {
    const { container } = header({ showOnlineStatus: false })
    expect(hasOnlineDot(container)).toBe(false)
  })
})
