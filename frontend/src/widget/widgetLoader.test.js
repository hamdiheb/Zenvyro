import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

// The loader is a plain script for other websites (public/zenvyro-widget.js), so it is run here as one.
const LOADER_SOURCE = readFileSync('public/zenvyro-widget.js', 'utf8')

function runLoader(attributes = {}) {
  const script = document.createElement('script')
  script.type = 'text/plain' // jsdom must not run or fetch it
  script.src = 'https://app.zenvyro.test/zenvyro-widget.js'
  script.dataset.widgetKey = 'wk_test'
  Object.assign(script.dataset, attributes)
  document.head.appendChild(script)
  new Function(LOADER_SOURCE)()
}

const findFrame = () => document.querySelector('iframe')

afterEach(() => {
  window.ZenvyroWidget?.destroy()
  document.head.innerHTML = ''
  vi.restoreAllMocks()
})

describe('widget loader', () => {
  it('adds the chat with no browser permissions and only the website address as referrer', () => {
    runLoader()

    expect(findFrame().src).toBe('https://app.zenvyro.test/widget?key=wk_test')
    expect(findFrame().getAttribute('allow')).toBe('')
    expect(findFrame().referrerPolicy).toBe('origin')
  })

  it('waits for the body when it runs in <head> (#171)', () => {
    const bodySpy = vi.spyOn(document, 'body', 'get').mockReturnValue(null)
    runLoader()
    bodySpy.mockRestore()
    expect(findFrame()).toBeNull()

    document.dispatchEvent(new Event('DOMContentLoaded'))
    expect(findFrame()).not.toBeNull()
  })

  it('adds nothing when it is removed before the body exists', () => {
    const bodySpy = vi.spyOn(document, 'body', 'get').mockReturnValue(null)
    runLoader()
    window.ZenvyroWidget.destroy()
    bodySpy.mockRestore()

    document.dispatchEvent(new Event('DOMContentLoaded'))
    expect(findFrame()).toBeNull()
  })

  it('does not pass on a business name from the website (#158)', () => {
    runLoader({ businessName: 'Someone Else' })

    expect(findFrame().src).not.toContain('Someone')
  })
})
