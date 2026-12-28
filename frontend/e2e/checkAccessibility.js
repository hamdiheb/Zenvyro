import { AxeBuilder } from '@axe-core/playwright'
import { expect } from '@playwright/test'

// Fails on a serious or critical accessibility problem on the page as it is now (#197).
export async function checkAccessibility(page) {
  // A page that is still fading in has pale text for a moment.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {}))))
  const { violations } = await new AxeBuilder({ page }).analyze()
  const serious = violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, help, nodes }) => `${id}: ${help}\n${nodes.map((node) => `  ${node.target.join(' ')}: ${node.failureSummary}`).join('\n')}`)
  expect.soft(serious, `accessibility of ${new URL(page.url()).pathname}`).toEqual([])
}
