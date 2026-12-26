// The business's brand colour for the chat widget (#208): the CSS values to put on the widget frame so that the launcher,
// header, buttons and the business's bubbles follow it. Text on it is black or white, whichever reads better.
const HEX_PATTERN = /^#[0-9a-f]{6}$/i

function toRgb(hex) {
  return [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16))
}

function toHex(channels) {
  return `#${channels.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`
}

// WCAG relative luminance, 0 (black) to 1 (white).
function luminance(channels) {
  const [red, green, blue] = channels.map((channel) => {
    const unit = channel / 255
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

function mix(channels, otherChannels, share) {
  return channels.map((channel, index) => channel * (1 - share) + otherChannels[index] * share)
}

const BLACK = [0, 0, 0]
const WHITE = [255, 255, 255]
const DARK_TEXT = [20, 22, 43]

export function isBrandColor(value) {
  return typeof value === 'string' && HEX_PATTERN.test(value)
}

// null when there is no valid colour: the widget keeps its own colours.
export function buildBrandStyle(hex) {
  if (!isBrandColor(hex)) {
    return null
  }
  const channels = toRgb(hex)
  // White text needs a contrast of 4.5 : 1, which is a luminance of about 0.18 or less.
  const isDark = luminance(channels) <= 0.18
  const onPrimary = isDark ? WHITE : DARK_TEXT
  // As text on white or on the soft background, the colour is darkened until it can be read.
  let textChannels = channels
  while (luminance(textChannels) > 0.18 && textChannels !== BLACK) {
    textChannels = mix(textChannels, BLACK, 0.1)
    if (textChannels.every((channel) => channel < 3)) {
      textChannels = BLACK
    }
  }
  return {
    '--color-primary': hex.toLowerCase(),
    '--color-primary-hover': toHex(mix(channels, isDark ? BLACK : WHITE, 0.15)),
    '--color-primary-text': toHex(textChannels),
    '--color-primary-soft': toHex(mix(channels, WHITE, 0.9)),
    '--color-on-primary': toHex(onPrimary),
    '--color-bubble-agent': hex.toLowerCase(),
  }
}
