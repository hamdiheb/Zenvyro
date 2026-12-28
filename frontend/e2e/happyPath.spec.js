import { expect, test } from '@playwright/test'
import { checkAccessibility } from './checkAccessibility.js'

// The path every customer of ours takes, from an empty database (#196): sign up, add a rule, a visitor writes, the owner
// takes over, the reply is reviewed, approved and reaches the visitor.
const OWNER = { email: 'owner@e2e.test', password: 'correct-horse-battery' }

test('from sign-up to an approved reply', async ({ page, browser }) => {
  await test.step('the public pages', async () => {
    for (const path of ['/', '/sign-in', '/sign-up', '/forgot-password']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      await checkAccessibility(page)
    }
  })

  await test.step('sign up', async () => {
    await page.goto('/sign-up')
    await page.getByLabel('Business name').fill('E2E Shoes')
    await page.getByLabel('Your name').fill('Olivia Owner')
    await page.getByLabel('Work email').fill(OWNER.email)
    await page.getByLabel('Password', { exact: true }).fill(OWNER.password)
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page).toHaveURL(/\/dashboard/)
  })

  await test.step('add a rule and open it with the keyboard', async () => {
    await page.goto('/dashboard/rules')
    await page.getByRole('button', { name: 'New rule' }).first().click()
    const drawer = page.getByRole('dialog')
    await drawer.getByLabel('Title').fill('Never promise a delivery date')
    await drawer.getByLabel('Description').fill('Do not promise when an order arrives.')
    await drawer.getByRole('button', { name: 'Add rule' }).click()
    const ruleButton = page.getByRole('button', { name: /Never promise a delivery date/ })
    await ruleButton.focus()
    await page.keyboard.press('Enter')
    await expect(drawer.getByLabel('Title')).toHaveValue('Never promise a delivery date')
    await checkAccessibility(page)
    await page.keyboard.press('Escape')
    await expect(ruleButton).toBeFocused()
  })

  await test.step('the other staff pages', async () => {
    const paths = ['/dashboard', '/dashboard/rules', '/dashboard/knowledge', '/dashboard/canned-responses', '/dashboard/labels', '/dashboard/customers',
      '/dashboard/settings/ai',      '/dashboard/settings/versions', '/dashboard/team', '/dashboard/install', '/dashboard/analytics', '/dashboard/audit-log',
      '/dashboard/data-privacy', '/account']
    for (const path of paths) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      await page.waitForLoadState('networkidle')
      await checkAccessibility(page)
    }
  })

  const { business } = await (await page.request.get('/api/business')).json()
  const visitorContext = await browser.newContext()
  const visitor = await visitorContext.newPage()

  await test.step('a visitor writes', async () => {
    await visitor.goto(`/widget?key=${business.widgetKey}`)
    await visitor.getByRole('button', { name: 'Open chat' }).click()
    await visitor.getByLabel('Name (optional)').fill('Vera Visitor')
    await checkAccessibility(visitor)
    await visitor.getByRole('button', { name: 'Start chat' }).click()
    await visitor.getByLabel('Message', { exact: true }).fill('Do you have the blue shoes in size 42?')
    await visitor.getByRole('button', { name: 'Send message' }).click()
  })

  await test.step('the owner takes over and sends a reviewed reply', async () => {
    await page.goto('/agent')
    await page.getByText('Vera Visitor').first().click()
    await expect(page.getByRole('region', { name: 'Messages' })).toContainText('Do you have the blue shoes')
    await page.getByRole('button', { name: 'Hand back to AI' }).click()
    await page.getByRole('button', { name: 'Take over' }).first().click()
    await expect(page.getByRole('button', { name: 'Hand back to AI' })).toBeVisible()
    await page.getByLabel('Reply to customer').fill('Yes, we have them in blue.')
    await checkAccessibility(page)
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('button', { name: 'Approve and send' }).click()
  })

  await test.step('the visitor gets it', async () => {
    const answer = (await (await page.request.get('/api/conversations')).json()).conversations[0].lastMessage.preview
    expect(answer).not.toContain('Do you have')
    await expect(visitor.getByText(answer).last()).toBeVisible()
    await checkAccessibility(visitor)
  })
  await visitorContext.close()
})
