// The embed code a business pastes on its website (see public/zenvyro-widget.js).

function escapeHtmlAttribute(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// appOrigin: where this app runs, which also serves the loader script and the chat.
export function buildWidgetSnippet({ appOrigin, widgetKey }) {
  return `<script\n  src="${appOrigin}/zenvyro-widget.js"\n  data-widget-key="${escapeHtmlAttribute(widgetKey)}"\n  async\n></script>`
}

// Opens the chat on its own page, as a visitor would see it, to test it before installing.
export function buildWidgetTestUrl({ appOrigin, widgetKey }) {
  const testUrl = new URL('/widget', appOrigin)
  testUrl.searchParams.set('key', widgetKey)
  return testUrl.toString()
}
