import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../../hooks/useToast.jsx'
import { AppShell } from '../AppShell'
import { StaffPage } from '../StaffPage'

vi.mock('../../../hooks/useEscalatedCount.js', () => ({ useEscalatedCount: () => ({ escalatedCount: 0 }) }))
vi.mock('../../../hooks/useCurrentUser.jsx', () => ({
  useCurrentUser: () => ({
    currentUser: { id: 'user-id', name: 'Ada Admin', email: 'ada@shop.test', role: 'admin', emailVerifiedAt: '2027-03-01T10:00:00Z' },
    businessName: 'Shop',
    signOut: vi.fn(),
  }),
}))

function openMenu() {
  render(
    <MemoryRouter initialEntries={['/agent']}>
      <ToastProvider>
        <AppShell>
          <StaffPage title="Inbox">
            <p>Page</p>
          </StaffPage>
        </AppShell>
      </ToastProvider>
    </MemoryRouter>,
  )
  const menuButton = screen.getByRole('button', { name: 'Open menu' })
  menuButton.focus()
  fireEvent.click(menuButton)
  return { menuButton, menu: screen.getByRole('dialog', { name: 'Menu' }) }
}

afterEach(cleanup)

describe('staff menu on small screens', () => {
  it('moves focus into the menu, and back to the button on Escape', () => {
    const { menuButton, menu } = openMenu()
    expect(menu.contains(document.activeElement)).toBe(true)

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(menuButton)
  })

  it('closes when a link to the same page with other filters is followed', () => {
    const { menu } = openMenu()
    const assignedLink = [...menu.querySelectorAll('a')].find((link) => link.textContent === 'Assigned to me')
    fireEvent.click(assignedLink)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
