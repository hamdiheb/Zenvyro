// Types that belong to no single file, for the type checker only (`npm run typecheck`, see jsconfig.json).
import 'react'

declare module 'react' {
  interface CSSProperties {
    // CSS variables in a style attribute, such as '--step'.
    [variableName: `--${string}`]: string | number | undefined
  }
}

declare global {
  interface Window {
    // Set by the embed loader (public/zenvyro-widget.js) on the page of the host website.
    ZenvyroWidget?: { destroy: () => void }
  }
}
