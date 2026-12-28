// The transactional emails Zenvyro sends (#200). Each template turns its data into { subject, text, html }.
// Values are escaped in the HTML version. Keep personal data out: link, business and inviter names only,
// never customer messages. The one exception is conversationReply: it brings the team's own reply to the customer.

const PRODUCT_NAME = 'Zenvyro'

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function withArticle(word) {
  return /^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`
}

// One layout for every email: a heading, paragraphs, one button, and the link spelled out for clients
// that block buttons. Without buttonLink there is no button.
function renderLayout({ heading, paragraphs, buttonLabel, buttonLink, footer }) {
  const paragraphHtml = paragraphs
    .map((paragraph) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#1f2933">${escapeHtml(paragraph)}</p>`)
    .join('')
  const buttonHtml = buttonLink
    ? `<p style="margin:24px 0"><a href="${escapeHtml(buttonLink)}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:bold">${escapeHtml(buttonLabel)}</a></p>
<p style="margin:0 0 16px;font-size:13px;color:#6b7280">Or open this link: <a href="${escapeHtml(buttonLink)}" style="color:#6b7280;word-break:break-all">${escapeHtml(buttonLink)}</a></p>`
    : ''
  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:24px;background:#f5f7fa;font-family:Helvetica,Arial,sans-serif">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:8px;padding:32px">
<h1 style="margin:0 0 20px;font-size:20px;color:#111827">${escapeHtml(heading)}</h1>
${paragraphHtml}
${buttonHtml}
<p style="margin:24px 0 0;font-size:12px;color:#9ca3af">${escapeHtml(footer)}</p>
</div></body></html>`
  const text = [heading, '', ...paragraphs.flatMap((paragraph) => [paragraph, '']), ...(buttonLink ? [`${buttonLabel}: ${buttonLink}`, ''] : []), footer].join('\n')
  return { html, text }
}

const TEMPLATES = Object.freeze({
  // data: { invitationLink, businessName, inviterName, role }
  invitation: ({ invitationLink, businessName, inviterName, role }) => ({
    subject: `${inviterName} invited you to ${businessName} on ${PRODUCT_NAME}`,
    ...renderLayout({
      heading: `Join ${businessName} on ${PRODUCT_NAME}`,
      paragraphs: [
        `${inviterName} invited you to join ${businessName} as ${withArticle(role)}.`,
        'Accept the invitation to choose your name and password. The link works once and expires in 7 days.',
      ],
      buttonLabel: 'Accept invitation',
      buttonLink: invitationLink,
      footer: 'If you did not expect this invitation, you can ignore this email.',
    }),
  }),
  // data: { resetLink, expiresInMinutes }
  passwordReset: ({ resetLink, expiresInMinutes }) => ({
    subject: `Reset your ${PRODUCT_NAME} password`,
    ...renderLayout({
      heading: 'Reset your password',
      paragraphs: [
        `Someone asked to reset the password of your ${PRODUCT_NAME} account. The link works once and expires in ${expiresInMinutes} minutes.`,
        'Resetting signs you out everywhere.',
      ],
      buttonLabel: 'Choose a new password',
      buttonLink: resetLink,
      footer: 'If you did not ask for this, ignore this email: your password stays the same.',
    }),
  }),
  // data: { signInLink, resetLink }. Someone signed up with an address that already has an account (#153).
  accountExists: ({ signInLink, resetLink }) => ({
    subject: `You already have a ${PRODUCT_NAME} account`,
    ...renderLayout({
      heading: 'You already have an account',
      paragraphs: [
        `Someone tried to create a ${PRODUCT_NAME} account with this email address, but it already has one. Sign in instead.`,
        `Forgot your password? Choose a new one here: ${resetLink}`,
      ],
      buttonLabel: 'Sign in',
      buttonLink: signInLink,
      footer: 'If this was not you, you can ignore this email: nothing changed in your account.',
    }),
  }),
  // data: { verificationLink, expiresInHours, deleteAfterDays }
  emailVerification: ({ verificationLink, expiresInHours = 24, deleteAfterDays = 7 }) => ({
    subject: `Confirm your email for ${PRODUCT_NAME}`,
    ...renderLayout({
      heading: 'Confirm your email address',
      paragraphs: [
        `Confirm this address to finish setting up your ${PRODUCT_NAME} account. Until you do, your chat widget and AI replies stay off.`,
        `The link works for ${expiresInHours} hours. An account that is not confirmed within ${deleteAfterDays} days is deleted.`,
      ],
      buttonLabel: 'Confirm email',
      buttonLink: verificationLink,
      footer: 'If you did not create an account, you can ignore this email.',
    }),
  }),
  // data: { confirmationLink, newEmail, expiresInHours }. Sent to the new address (#206).
  emailChange: ({ confirmationLink, newEmail, expiresInHours = 24 }) => ({
    subject: `Confirm your new email for ${PRODUCT_NAME}`,
    ...renderLayout({
      heading: 'Confirm your new email address',
      paragraphs: [
        `You asked to sign in to ${PRODUCT_NAME} with ${newEmail} from now on. Your account keeps using the old address until you confirm this one.`,
        `The link works once, for ${expiresInHours} hours.`,
      ],
      buttonLabel: 'Confirm new email',
      buttonLink: confirmationLink,
      footer: 'If you did not ask for this, ignore this email: nothing changes.',
    }),
  }),
  // data: { newEmail, resetLink }. Sent to the old address once the change is done (#206).
  emailChanged: ({ newEmail, resetLink }) => ({
    subject: `Your ${PRODUCT_NAME} email address was changed`,
    ...renderLayout({
      heading: 'Your email address was changed',
      paragraphs: [
        `Your ${PRODUCT_NAME} account now signs in with ${newEmail}. This address will not get account emails any more.`,
        'If you did not make this change, reset your password straight away and tell your workspace owner.',
      ],
      buttonLabel: 'Reset password',
      buttonLink: resetLink,
      footer: 'If you made this change, you do not need to do anything.',
    }),
  }),
  // data: { businessName, conversationLink, settingsLink }. Nothing about the customer or why: that stays in the inbox (#224).
  escalationAlert: ({ businessName, conversationLink, settingsLink }) => ({
    subject: `A customer is waiting for a person at ${businessName}`,
    ...renderLayout({
      heading: 'A customer is waiting for you',
      paragraphs: [
        `A conversation at ${businessName} needs a person, and nobody has answered yet.`,
        'Other customers may be waiting too. We send at most one of these emails every 10 minutes.',
      ],
      buttonLabel: 'Open the conversation',
      buttonLink: conversationLink,
      footer: `You can switch these emails off in your account settings: ${settingsLink}`,
    }),
  }),
  // data: { businessName, replies: [text], chatLink }. chatLink is null when the website is not known (#228).
  conversationReply: ({ businessName, replies, chatLink }) => ({
    subject: `${businessName} answered your message`,
    ...renderLayout({
      heading: `${businessName} answered your message`,
      paragraphs: [
        ...replies.flatMap((reply) => reply.split(/\n+/).filter((line) => line.trim())),
        `To answer, open the chat on the ${businessName} website again, in the browser you used before.`,
      ],
      buttonLabel: 'Open the website',
      buttonLink: chatLink,
      footer: `You get this email because this address was given in the chat of ${businessName}. Please do not reply to it: the team only reads the chat. If it was not you, you can ignore this email.`,
    }),
  }),
  // data: { businessName, deletionDate, settingsLink }. deletionDate is already formatted (15/03/2027).
  workspaceDeletionScheduled: ({ businessName, deletionDate, settingsLink }) => ({
    subject: `${businessName} will be deleted on ${deletionDate}`,
    ...renderLayout({
      heading: 'Your workspace is scheduled for deletion',
      paragraphs: [
        `The ${businessName} workspace and everything in it (team, customers, conversations, rules and articles) will be permanently deleted on ${deletionDate}.`,
        'Until then the chat widget is off. You can cancel the deletion at any time before that date.',
      ],
      buttonLabel: 'Review or cancel',
      buttonLink: settingsLink,
      footer: `If you did not ask for this, sign in and cancel the deletion, then change your password.`,
    }),
  }),
})

export const EMAIL_TEMPLATE_NAMES = Object.freeze(Object.keys(TEMPLATES))

// Returns { subject, text, html }. Throws for an unknown template.
export function renderEmail(templateName, data) {
  const template = TEMPLATES[templateName]
  if (!template) {
    throw new Error(`Unknown email template "${templateName}".`)
  }
  return template(data)
}
