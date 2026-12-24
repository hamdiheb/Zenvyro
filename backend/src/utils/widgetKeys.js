import { randomBytes } from 'node:crypto'

// Widget keys are "wk_" followed by 32 lowercase hex characters. They are public: they sit in the embed code.
export function createWidgetKey() {
  return `wk_${randomBytes(16).toString('hex')}`
}
