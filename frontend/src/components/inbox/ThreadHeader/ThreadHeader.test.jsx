import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ThreadHeader } from './ThreadHeader.jsx'

afterEach(cleanup)

describe('who the customer is (#164)', () => {
  it.each([[true, 'Verified'], [false, 'Not verified'], [undefined, 'Not verified']])('verified %s shows "%s"', (isCustomerVerified, label) => {
    render(<ThreadHeader conversation={{ customerName: 'Ana', status: 'open', mode: 'human', isCustomerVerified }} />)

    expect(screen.getByText(label)).toBeTruthy()
  })
})
