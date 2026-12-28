import { useEffect } from 'react'
import { t } from '../i18n/staffTexts.js'

const PRODUCT_NAME = 'Zenvyro'
export const readHomeDocumentTitle = () => t('Zenvyro: AI support that follows your rules')

// "{Page} · Zenvyro" on every page (DESIGN_GUIDELINES.md §9). Pass isExact to use the text as is.
export function useDocumentTitle(pageTitle, { isExact = false } = {}) {
  useEffect(() => {
    if (!pageTitle) {
      return
    }
    document.title = isExact ? pageTitle : `${pageTitle} · ${PRODUCT_NAME}`
  }, [pageTitle, isExact])
}
