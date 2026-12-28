import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { RULE_TEMPLATES } from '../utils/ruleTemplates.js'
import { RulesPage } from './RulesPage.jsx'

const createRule = vi.fn(() => Promise.resolve({ configVersion: { versionNumber: 2 } }))
const rulesState = { rules: [], isLoading: false, errorMessage: '', createRule, updateRule: vi.fn(), removeRule: vi.fn(), reloadRules: vi.fn() }

vi.mock('../hooks/useBusinessRules.js', () => ({ useBusinessRules: () => rulesState }))
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => ({ currentUser: { role: 'owner' } }) }))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast: () => {} }) }))
vi.mock('../components/layout/StaffPage', () => ({ StaffPage: ({ navbarActions, children }) => <div>{navbarActions}{children}</div> }))
afterEach(cleanup)

it('fills the form from a template, and saves only what the person confirms (#241)', async () => {
  render(<RulesPage />)
  // Once in the top bar, once in the empty list.
  fireEvent.click(screen.getAllByRole('button', { name: 'Use a template' })[0])
  fireEvent.click(screen.getByRole('button', { name: /Never promise a refund/ }))
  expect(createRule).not.toHaveBeenCalled()
  const form = screen.getByRole('dialog', { name: 'New business rule' })
  fireEvent.change(within(form).getByLabelText('Title'), { target: { value: 'Refunds need a person' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Add rule' }))
  await waitFor(() =>
    expect(createRule).toHaveBeenCalledWith(expect.objectContaining({ title: 'Refunds need a person', severity: 'critical', isEnabled: true })),
  )
})

it('starts empty without a template, and marks templates that are already used', () => {
  rulesState.rules = [{ id: 'one', title: RULE_TEMPLATES[0].title, description: 'Text', severity: 'high', isEnabled: true, updatedAt: '2027-03-15T10:00:00Z' }]
  render(<RulesPage />)
  fireEvent.click(screen.getByRole('button', { name: 'Use a template' }))
  expect(screen.getByRole('button', { name: new RegExp(`${RULE_TEMPLATES[0].title}.*Already added`) }).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  fireEvent.click(screen.getByRole('button', { name: 'New rule' }))
  expect(screen.getByLabelText('Title').value).toBe('')
})
