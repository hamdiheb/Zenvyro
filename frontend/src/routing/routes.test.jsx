import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { endStaffSession } from '../api/staffSession.js'
import { ToastProvider } from '../hooks/useToast.jsx'
import { claimReload, loadPage, PageLoadError } from './pageLoading.js'
import { routes } from './routes.jsx'

// The real route table (#195), with small stand-ins for the pages that need live data.

const pageState = vi.hoisted(() => ({ isRulesPageBroken: false, isWidgetBroken: false, sidebarMounts: 0 }))

vi.mock('../components/layout/Sidebar', async () => {
  const { useEffect } = await import('react')
  return {
    Sidebar: () => {
      useEffect(() => {
        pageState.sidebarMounts += 1
      }, [])
      return <nav>Staff menu</nav>
    },
  }
})
vi.mock('../dashboard/OverviewPage.jsx', () => ({ OverviewPage: () => <p>Overview page</p> }))
vi.mock('../dashboard/RulesPage.jsx', () => ({
  RulesPage: () => {
    if (pageState.isRulesPageBroken) throw new Error('secret detail')
    return <p>Rules page</p>
  },
}))
vi.mock('../widget/WidgetPage.jsx', () => ({
  WidgetPage: () => {
    if (pageState.isWidgetBroken) throw new Error('secret detail')
    return <p>Chat</p>
  },
}))
vi.mock('../home/HomePage.jsx', async () => {
  const { PublicNavbar } = await import('../components/layout/PublicNavbar')
  return { HomePage: () => <PublicNavbar links={[]} /> }
})

const SETTINGS = {
  brandVoiceGuidelines: '',
  aiInstructions: '',
  defaultMode: 'human',
  handBackPolicy: 'managers_only',
  copilotBypassPolicy: 'nobody',
  escalationRules: [],
  modelTier: 'balanced',
}
const SESSION = {
  user: { id: 'user-id', name: 'Ada Admin', email: 'ada@shop.test', role: 'admin', emailVerifiedAt: '2027-03-01T10:00:00Z' },
  business: { id: 'business-id', name: 'Shop', deletionDueAt: null },
}

let isSignedIn
let router

function answer(path) {
  if (path === '/api/authentication/me') {
    return isSignedIn ? [200, SESSION] : [401, { error: 'You must be signed in.' }]
  }
  return [200, { settings: SETTINGS, version: 1 }]
}

async function open(path) {
  router = createMemoryRouter(routes, { initialEntries: [path] })
  await act(async () => {
    render(
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>,
    )
  })
}

const goTo = (path) => act(async () => router.navigate(path))
const countSessionRequests = () => fetch.mock.calls.filter(([path]) => path === '/api/authentication/me').length

beforeEach(() => {
  Object.assign(pageState, { isRulesPageBroken: false, isWidgetBroken: false, sidebarMounts: 0 })
  isSignedIn = true
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', vi.fn(async (path) => {
    const [status, body] = answer(path)
    return new Response(JSON.stringify(body), { status })
  }))
})

afterEach(() => {
  cleanup()
  endStaffSession()
  vi.unstubAllGlobals()
})

describe('staff pages', () => {
  it('keep the shell mounted when the person moves between them', async () => {
    await open('/dashboard')
    await screen.findByText('Overview page')
    await goTo('/dashboard/rules')
    await screen.findByText('Rules page')
    expect(pageState.sidebarMounts).toBe(1)
    expect(countSessionRequests()).toBe(1)
  })

  it('show an error page inside the shell when one fails, and the next page works again', async () => {
    pageState.isRulesPageBroken = true
    await open('/dashboard/rules')
    expect((await screen.findByRole('alert')).textContent).toContain('This page stopped working')
    expect(screen.getByText('Staff menu')).toBeTruthy()
    expect(document.body.textContent).not.toContain('secret detail')

    await goTo('/dashboard')
    await screen.findByText('Overview page')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('send a signed-out person to sign-in', async () => {
    isSignedIn = false
    await open('/dashboard/rules')
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'))
    expect(router.state.location.state.returnPath).toBe('/dashboard/rules')
  })
})

describe('public pages', () => {
  it('show a 404 page for an unknown address and keep the address', async () => {
    await open('/no-such-page')
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/no-such-page')
  })

  it('do not ask for the session on a browser where nobody signed in, until a page needs it', async () => {
    await open('/')
    await screen.findByText('Sign in')
    expect(countSessionRequests()).toBe(0)
    await goTo('/dashboard')
    await screen.findByText('Overview page')
    expect(countSessionRequests()).toBe(1)
  })

  it('show Open dashboard to someone who signed in here before', async () => {
    localStorage.setItem('zenvyro.hasSignedIn', 'true')
    await open('/')
    expect(await screen.findByText('Open dashboard')).toBeTruthy()
  })
})

describe('the widget', () => {
  it('leaves a button to start the chat again when it fails', async () => {
    pageState.isWidgetBroken = true
    await open('/widget?key=wk_test')
    expect(await screen.findByRole('button', { name: /The chat stopped working/ })).toBeTruthy()
    expect(countSessionRequests()).toBe(0)
  })
})

describe('unsaved AI settings', () => {
  async function changeSettings() {
    await open('/dashboard/settings/ai')
    fireEvent.change(await screen.findByLabelText('AI instructions'), { target: { value: 'Be kind.' } })
    await goTo('/dashboard')
  }

  it('ask before leaving, and stay with the text when the person says so', async () => {
    await changeSettings()
    fireEvent.click(await screen.findByText('Stay on this page'))
    expect(router.state.location.pathname).toBe('/dashboard/settings/ai')
    expect(screen.getByLabelText('AI instructions').value).toBe('Be kind.')
  })

  it('are dropped when the person leaves anyway', async () => {
    await changeSettings()
    await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Leave without saving' })))
    expect(await screen.findByText('Overview page')).toBeTruthy()
  })

  it('do not hold back someone whose session ended', async () => {
    await open('/dashboard/settings/ai')
    fireEvent.change(await screen.findByLabelText('AI instructions'), { target: { value: 'Be kind.' } })
    const { requestJson } = await import('../api/apiClient.js')
    fetch.mockImplementation(async () => new Response(JSON.stringify({ error: 'Ended.' }), { status: 401 }))
    await act(async () => { requestJson('/api/labels').catch(() => {}) })
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'))
  })
})

describe('page files', () => {
  it('turn a failed download into a PageLoadError', async () => {
    const failingLoad = loadPage(() => Promise.reject(new TypeError('Failed to fetch')), 'AnyPage')
    await expect(failingLoad()).rejects.toBeInstanceOf(PageLoadError)
  })

  it('allow one reload a minute', () => {
    expect(claimReload(1_000_000)).toBe(true)
    expect(claimReload(1_030_000)).toBe(false)
    expect(claimReload(1_061_000)).toBe(true)
  })
})
