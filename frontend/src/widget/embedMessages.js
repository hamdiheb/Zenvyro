// Messages shared with the embed loader (public/zenvyro-widget.js).
export const WIDGET_READY_MESSAGE_TYPE = 'zenvyro:widget-ready'
export const WIDGET_STATE_MESSAGE_TYPE = 'zenvyro:widget-state'
export const HOST_VIEWPORT_MESSAGE_TYPE = 'zenvyro:host-viewport'
// The signed-in customer the host page names, or null (#217). Always sent once the widget is ready.
export const HOST_IDENTITY_MESSAGE_TYPE = 'zenvyro:identity'
export const isEmbedded = window.parent !== window

// Only the open state and the look of the launcher are shared, never chat content, so any host origin may receive it.
// position: 'left' | 'right'. hasLauncherText: the closed launcher needs more room for its words.
export function reportWidgetState({ isOpen, position = 'right', hasLauncherText = false }) {
  if (isEmbedded) {
    window.parent.postMessage({ type: WIDGET_STATE_MESSAGE_TYPE, isOpen, position, hasLauncherText }, '*')
  }
}

// The iframe must be see-through around the launcher and the window.
export function makePageTransparent() {
  document.documentElement.style.background = 'transparent'
  document.body.style.background = 'transparent'
}
