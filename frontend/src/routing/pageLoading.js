// Every page is its own JavaScript file, loaded when it is first opened (#195), so the chat widget on a customer's
// website does not download the staff app.
//
// After a release the old files are gone. A tab opened before it then cannot load a page it has not used yet, and
// one reload fixes that. RouteErrorPage does the reload: by then the address is already the new page's.

const RELOADED_AT_STORAGE_KEY = 'zenvyro.pageReloadedAt'
const MINIMUM_MILLISECONDS_BETWEEN_RELOADS = 60_000

export class PageLoadError extends Error {
  constructor(cause) {
    super('The page could not be loaded.', { cause })
    this.name = 'PageLoadError'
  }
}

// The value of a route's `lazy`: loadPage(() => import('../x/XPage.jsx'), 'XPage').
// Pass 'ErrorBoundary' as routeProperty for a route's error page.
export function loadPage(importModule, componentName, routeProperty = 'Component') {
  return async () => {
    try {
      const pageModule = await importModule()
      return { [routeProperty]: pageModule[componentName] }
    } catch (error) {
      throw new PageLoadError(error)
    }
  }
}

// True when a reload may help. Not twice in a minute, so a page that is really broken cannot reload for ever.
export function claimReload(now = Date.now()) {
  try {
    const reloadedAt = Number(sessionStorage.getItem(RELOADED_AT_STORAGE_KEY))
    if (now - reloadedAt < MINIMUM_MILLISECONDS_BETWEEN_RELOADS) {
      return false
    }
    sessionStorage.setItem(RELOADED_AT_STORAGE_KEY, String(now))
    return true
  } catch {
    return false
  }
}
