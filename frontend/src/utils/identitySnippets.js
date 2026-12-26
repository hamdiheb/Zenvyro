// Code a business pastes into its own website to sign the id of its signed-in customer (#217). The secret stays on
// the server of the business: only the id and the signature go to the page.

export const IDENTITY_SNIPPET_LANGUAGES = [
  { value: 'node', label: 'Node.js' },
  { value: 'php', label: 'PHP' },
  { value: 'python', label: 'Python' },
]

const SERVER_SNIPPETS = {
  node: `// On your server. ZENVYRO_IDENTITY_SECRET is the secret from this page, kept out of your pages and your repository.
import { createHmac } from 'node:crypto'

const userHash = createHmac('sha256', process.env.ZENVYRO_IDENTITY_SECRET)
  .update(String(user.id))
  .digest('hex')`,
  php: `<?php
// On your server. ZENVYRO_IDENTITY_SECRET is the secret from this page, kept out of your pages and your repository.
$userHash = hash_hmac('sha256', (string) $user->id, getenv('ZENVYRO_IDENTITY_SECRET'));`,
  python: `# On your server. ZENVYRO_IDENTITY_SECRET is the secret from this page, kept out of your pages and your repository.
import hashlib, hmac, os

user_hash = hmac.new(
    os.environ["ZENVYRO_IDENTITY_SECRET"].encode(), str(user.id).encode(), hashlib.sha256
).hexdigest()`,
}

export function buildServerSnippet(language) {
  return SERVER_SNIPPETS[language] ?? SERVER_SNIPPETS.node
}

// In the page, before the widget code. Pass the values your server made.
export const PAGE_SNIPPET = `<script>
  window.zenvyroIdentity = {
    userId: "CUSTOMER_ID",      // the id you signed
    userHash: "SIGNATURE",      // the hex value your server made
    name: "Customer name",      // optional, not signed
    email: "customer@example.com" // optional, not signed
  }
</script>
<!-- then the widget code from step 1 -->
<!-- after sign-in or sign-out without a reload: ZenvyroWidget.identify({ userId, userHash }) or identify(null) -->`
