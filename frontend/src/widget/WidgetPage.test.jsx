import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getWidgetSettings } from '../api/widgetApi.js'
import { WidgetPage } from './WidgetPage.jsx'

vi.mock('socket.io-client', () => ({ io: vi.fn() }))
vi.mock('../api/widgetApi.js', () => ({
  getWidgetSettings: vi.fn(),
  getWidgetSession: vi.fn(),
  listWidgetMessagesAfterSequence: vi.fn(),
  postWidgetMessage: vi.fn(),
  startWidgetSession: vi.fn(),
  rateWidgetConversation: vi.fn(),
}))

afterEach(cleanup)

describe('business name in the chat (#158)', () => {
  it('shows the name from the server and ignores one in the address', async () => {
    getWidgetSettings.mockResolvedValue({ business: { name: 'Real Shop' }, widget: {} })
    render(
      <MemoryRouter initialEntries={['/widget?key=wk_test&open=1&name=Fake+Shop']}>
        <WidgetPage />
      </MemoryRouter>,
    )

    expect((await screen.findAllByText(/Real Shop/)).length).toBeGreaterThan(0)
    expect(screen.queryByText(/Fake Shop/)).toBeNull()
  })
})
