// Zenvyro chat widget loader. Paste on any website:
//   <script src="https://YOUR-ZENVYRO-ORIGIN/zenvyro-widget.js" data-widget-key="wk_…" async></script>
// It works in <head> or <body>. The chat shows the business name saved in Zenvyro: the page cannot change it (#158).
// data-language is optional: en, es or ca. Without it the chat speaks the visitor's browser language.
// It adds one fixed iframe at the bottom-right. The chat runs inside the iframe, so the host
// site's CSS cannot change it. The iframe tells this script when it opens or closes, and the
// script resizes the iframe to fit. No other build is needed.
//
// Signed-in customers (optional): your server signs the customer's id with the secret from the Install widget page,
// hex(HMAC-SHA256(secret, userId)), and the page tells the widget before or after it loads:
//   window.zenvyroIdentity = { userId: '42', userHash: '<hex>', name: 'Ana', email: 'ana@example.com' }
//   ZenvyroWidget.identify({ userId, userHash, name, email })   // after sign-in, or identify(null) after sign-out
// The signature is checked on the Zenvyro server. Never put the secret in the page.
;(function loadZenvyroWidget() {
  if (window.ZenvyroWidget) {
    return
  }

  var loaderScript = document.currentScript || document.querySelector('script[data-widget-key]')
  if (!loaderScript) {
    return
  }

  var widgetKey = loaderScript.getAttribute('data-widget-key') || ''
  var language = loaderScript.getAttribute('data-language') || ''
  var widgetOrigin = new URL(loaderScript.src, window.location.href).origin
  var MOBILE_MAXIMUM_WIDTH = 480
  var CLOSED_SIZE = { width: '88px', height: '88px' }
  // With words next to the launcher (#208) the closed frame is wider.
  var CLOSED_SIZE_WITH_TEXT = { width: '300px', height: '88px' }
  var OPEN_SIZE = { width: '402px', height: '660px' }

  var widgetFrame = document.createElement('iframe')
  var frameSource = new URL('/widget', widgetOrigin)
  frameSource.searchParams.set('key', widgetKey)
  if (language) {
    frameSource.searchParams.set('lang', language)
  }
  widgetFrame.src = frameSource.toString()
  widgetFrame.title = 'Chat with us'
  widgetFrame.setAttribute('allowtransparency', 'true')
  // Only the website's address, never the page: Firefox needs it to check the allowed websites (#202).
  widgetFrame.referrerPolicy = 'origin'
  // The chat uses no camera, microphone, location or other browser permission.
  widgetFrame.setAttribute('allow', '')

  var baseFrameStyle = {
    position: 'fixed',
    right: '0',
    bottom: '0',
    border: '0',
    background: 'transparent',
    colorScheme: 'normal',
    zIndex: '2147483000',
    maxWidth: '100vw',
    maxHeight: '100vh',
  }
  Object.keys(baseFrameStyle).forEach(function applyStyle(styleName) {
    widgetFrame.style[styleName] = baseFrameStyle[styleName]
  })

  var hasLauncherText = false
  function resizeFrame(isOpen) {
    var isMobileScreen = window.innerWidth <= MOBILE_MAXIMUM_WIDTH
    var frameSize = hasLauncherText ? CLOSED_SIZE_WITH_TEXT : CLOSED_SIZE
    if (isOpen) {
      frameSize = isMobileScreen ? { width: '100vw', height: '100vh' } : OPEN_SIZE
    }
    widgetFrame.style.width = frameSize.width
    widgetFrame.style.height = frameSize.height
  }

  // Only this page knows the real screen width (the iframe is always small), so it tells the
  // widget whether to use the full-screen phone layout.
  function sendHostViewport() {
    if (widgetFrame.contentWindow) {
      widgetFrame.contentWindow.postMessage(
        { type: 'zenvyro:host-viewport', isCompactLayout: window.innerWidth <= MOBILE_MAXIMUM_WIDTH },
        widgetOrigin,
      )
    }
  }

  // The customer the page says is signed in, or null. The widget always gets an answer, so it knows when to stop
  // waiting. Sent to the widget's own origin only.
  function sendIdentity(identity) {
    if (!widgetFrame.contentWindow) {
      return
    }
    var isIdentity = identity && typeof identity === 'object' && identity.userId && identity.userHash
    widgetFrame.contentWindow.postMessage(
      {
        type: 'zenvyro:identity',
        identity: isIdentity
          ? {
              userId: String(identity.userId),
              userHash: String(identity.userHash),
              name: identity.name ? String(identity.name) : '',
              email: identity.email ? String(identity.email) : '',
            }
          : null,
      },
      widgetOrigin,
    )
  }

  var isWidgetOpen = false
  function handleWidgetMessage(messageEvent) {
    var isFromWidget = messageEvent.origin === widgetOrigin && messageEvent.source === widgetFrame.contentWindow
    if (!isFromWidget || !messageEvent.data) {
      return
    }
    if (messageEvent.data.type === 'zenvyro:widget-ready') {
      sendHostViewport()
      sendIdentity(window.zenvyroIdentity)
    }
    if (messageEvent.data.type === 'zenvyro:widget-state') {
      isWidgetOpen = Boolean(messageEvent.data.isOpen)
      hasLauncherText = Boolean(messageEvent.data.hasLauncherText)
      // Only these two words are accepted: the chat is the business's own page, but a position is just a side.
      var isLeft = messageEvent.data.position === 'left'
      widgetFrame.style.left = isLeft ? '0' : 'auto'
      widgetFrame.style.right = isLeft ? 'auto' : '0'
      resizeFrame(isWidgetOpen)
    }
  }

  function handleWindowResize() {
    resizeFrame(isWidgetOpen)
    sendHostViewport()
  }

  resizeFrame(false)
  window.addEventListener('message', handleWidgetMessage)
  window.addEventListener('resize', handleWindowResize)
  // An async script in <head> can run before <body> exists (#171).
  function addFrameToPage() {
    document.body.appendChild(widgetFrame)
  }
  if (document.body) {
    addFrameToPage()
  } else {
    document.addEventListener('DOMContentLoaded', addFrameToPage, { once: true })
  }

  // destroy() lets single-page apps remove the widget when they leave the page.
  window.ZenvyroWidget = {
    identify: function identifyCustomer(identity) {
      window.zenvyroIdentity = identity || undefined
      sendIdentity(identity)
    },
    destroy: function destroyWidget() {
      window.removeEventListener('message', handleWidgetMessage)
      window.removeEventListener('resize', handleWindowResize)
      document.removeEventListener('DOMContentLoaded', addFrameToPage)
      widgetFrame.remove()
      delete window.ZenvyroWidget
    },
  }
})()
