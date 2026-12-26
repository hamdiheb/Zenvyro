// Messages shared with the embed loader (public/zenvyro-widget.js).
export const WIDGET_READY_MESSAGE_TYPE = 'zenvyro:widget-ready'
export const WIDGET_STATE_MESSAGE_TYPE = 'zenvyro:widget-state'
export const HOST_VIEWPORT_MESSAGE_TYPE = 'zenvyro:host-viewport'
export const isEmbedded = window.parent !== window

// Only the open state is shared, never chat content, so any host origin may receive it.
export function reportWidgetState(isOpen) {
  if (isEmbedded) {
    window.parent.postMessage({ type: WIDGET_STATE_MESSAGE_TYPE, isOpen }, '*')
  }
}

// The iframe must be see-through around the launcher and the window.
export function makePageTransparent() {
  document.documentElement.style.background = 'transparent'
  document.body.style.background = 'transparent'
}
