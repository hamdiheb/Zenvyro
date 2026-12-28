import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UserMenu } from '../components/layout/UserMenu'
import { DataTable } from '../components/ui/DataTable'
import { ChatMessageList } from '../components/widget/ChatMessageList'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key) => key }) }))

afterEach(cleanup)

const focusedText = () => document.activeElement.textContent

describe('keyboard and screen reader use (#197)', () => {
  it('moves through a menu with the arrows and gives the focus back on Escape', () => {
    render(
      <MemoryRouter>
        <UserMenu userName="Ada Admin" userRole="admin" onSignOut={() => {}} />
      </MemoryRouter>,
    )
    const button = screen.getByRole('button', { name: /Ada Admin/ })
    fireEvent.click(button)
    expect(focusedText()).toBe('Account settings')
    for (const [key, expected] of [['ArrowDown', 'Sign out'], ['ArrowDown', 'Account settings'], ['ArrowUp', 'Sign out'], ['Home', 'Account settings'], ['End', 'Sign out']]) {
      fireEvent.keyDown(document.activeElement, { key })
      expect(focusedText()).toBe(expected)
    }
    fireEvent.keyDown(document.activeElement, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(button)
  })

  it('opens a table row once, from its first cell or anywhere on it', () => {
    const onRowClick = vi.fn()
    const columns = [{ key: 'name', header: 'Name', render: (row) => row.name }, { key: 'size', header: 'Size', render: (row) => row.size }]
    render(<DataTable caption="Things" columns={columns} rows={[{ id: 'a', name: 'Lamp', size: 'Big' }]} getRowId={(row) => row.id} onRowClick={onRowClick} />)
    fireEvent.click(screen.getByRole('button', { name: 'Lamp' }))
    expect(onRowClick).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText('Big'))
    expect(onRowClick).toHaveBeenCalledTimes(2)
  })

  it('reads out only new answers in the chat', () => {
    const message = (id, senderType, body) => ({ id, senderType, body, createdAt: '2027-03-15T10:00:00Z' })
    const history = [message('1', 'ai', 'Old answer')]
    const show = (messages) => <ChatMessageList messages={messages} businessName="Shop" welcomeText="Welcome" />
    const { container, rerender } = render(show(history))
    const announced = () => container.querySelector('[aria-live]').textContent
    expect(announced()).toBe('')
    rerender(show([...history, message('2', 'customer', 'My question')]))
    expect(announced()).toBe('')
    rerender(show([...history, message('2', 'customer', 'My question'), message('3', 'ai', 'New answer')]))
    expect(announced()).toBe('Shop: New answer')
  })
})
