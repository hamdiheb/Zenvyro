import { useEffect } from 'react'

const PRODUCT_NAME = 'Zenvyro'
export const HOME_DOCUMENT_TITLE = 'Zenvyro: AI support that follows your rules'

// "{Page} · Zenvyro" on every page (DESIGN_GUIDELINES.md §9). Pass isExact to use the text as is.
export function useDocumentTitle(pageTitle, { isExact = false } = {}) {
  useEffect(() => {
    if (!pageTitle) {
      return
    }
    document.title = isExact ? pageTitle : `${pageTitle} · ${PRODUCT_NAME}`
  }, [pageTitle, isExact])
}
