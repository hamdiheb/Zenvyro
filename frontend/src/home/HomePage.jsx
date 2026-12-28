import { t } from '../i18n/staffTexts.js'
import { readHomeDocumentTitle, useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { PublicNavbar } from '../components/layout/PublicNavbar'
import { CorrectionHeroSection } from '../components/sections/CorrectionHeroSection'
import { TwoModesSection } from '../components/sections/TwoModesSection'
import { FeaturesSection } from '../components/sections/FeaturesSection'
import { SecuritySection } from '../components/sections/SecuritySection'
import { PricingSection } from '../components/sections/PricingSection'
import { FaqSection } from '../components/sections/FaqSection'
import { CallToActionBand } from '../components/sections/CallToActionBand'
import { PublicFooter } from '../components/layout/PublicFooter'
import { ButtonLink } from '../components/ui/Button'
import { PUBLIC_SECTION_LINKS } from './publicNavigationLinks.js'
import styles from './HomePage.module.css'

const MODES = [
  {
    value: 'ai',
    name: t('AI Autopilot'),
    summary: t('The AI answers routine questions within your rules.'),
    steps: [
      t('Customer asks'),
      t('AI understands the request'),
      t('AI searches your knowledge base'),
      t('AI checks your business rules'),
      t('AI replies'),
    ],
    finalStep: t('Escalates to a person when it is not sure'),
  },
  {
    value: 'human',
    name: t('Human Copilot'),
    summary: t('Your agents write, Zenvyro reviews before anything is sent.'),
    steps: [
      t('Customer asks'),
      t('Agent writes a draft'),
      t('Zenvyro reviews grammar, policy and tone'),
      t('Agent approves, edits or discards'),
    ],
    finalStep: t('Only the approved reply is sent'),
  },
]

// Only what is true in the code. No certifications until legally confirmed ([TO CONFIRM]).
const SECURITY_FACTS = [
  {
    title: t('Your data stays yours'),
    description: t("Each business's data is isolated. Every query is scoped to the business, enforced by the database."),
  },
  { title: t('Secure staff sessions'), description: t('Staff sessions use secure, HttpOnly cookies.') },
  {
    title: t('An audit trail you can read'),
    description: t('Every mode, status and assignment change is recorded in an append-only audit trail.'),
  },
  {
    title: t('No unapproved replies'),
    description: t('Nothing a human agent writes reaches a customer without approval in Human Copilot mode.'),
  },
]

// Only what exists today. No prices: there is no billing in the product.
const FREE_PLAN = {
  priceLine: t('Free during early access'),
  included: [
    t('Website chat widget'),
    t('Shared inbox with assignment and labels'),
    t('Human Copilot review and approval'),
    t('Business rules and knowledge base'),
    t('Team members with roles'),
    t('Audit trail'),
  ],
  ctaLabel: t('Start free now'),
  ctaTo: '/sign-up',
  footnote: t('Usage limits may apply during early access.'),
}

const FAQ_QUESTIONS = [
  {
    id: 'unseen-messages',
    question: t('Does the AI send messages without my team seeing them?'),
    answer:
      t('In Human Copilot mode, never. In AI Autopilot mode the AI replies within your rules and escalates when it is unsure.'),
  },
  {
    id: 'skip-review',
    question: t('Can an agent skip the review?'),
    answer:
      t('Only if your business allows it, and only when the review could not run. Every skipped review is recorded.'),
  },
  {
    id: 'add-chat',
    question: t('How do I add the chat to my website?'),
    answer: t('Add one script tag. You will find it on the Install widget page in your dashboard.'),
  },
  {
    id: 'switch-modes',
    question: t('Can I switch a conversation between AI and a person?'),
    answer: t('Yes. Use Take over to write the replies yourself, and Hand back to AI to give the conversation back.'),
  },
  {
    id: 'ai-knowledge',
    question: t('What does the AI know about my business?'),
    answer: t('Only your knowledge base, your rules and your settings.'),
  },
  { id: 'free', question: t('Is it really free?'), answer: t('Yes, during early access.') },
]

// The public landing page (DESIGN_GUIDELINES.md §4). Sections are components in components/sections.
export function HomePage() {
  useDocumentTitle(readHomeDocumentTitle(), { isExact: true })

  return (
    <div className={styles.page}>
      <PublicNavbar links={PUBLIC_SECTION_LINKS} />
      <main>
        <CorrectionHeroSection
          id="product"
          titleLines={[t('Every reply on brand.'), t('Every promise on policy.')]}
          description={t('Zenvyro answers your customers with AI, and checks every message your team writes before it is sent: grammar, tone and your business rules, in one review.')}
          actions={
            <>
              <ButtonLink to="/sign-up" size="large">
                {t('Start free now')}
              </ButtonLink>
              <ButtonLink to="/demo-store" variant="secondary" size="large">
                {t('See the live demo')}
              </ButtonLink>
            </>
          }
          note={t('Free during early access. No credit card.')}
        />
        <TwoModesSection
          id="how-it-works"
          title={t('Two ways to answer, one set of rules')}
          description={t('Let the AI handle routine questions, or keep a person on every reply. Your rules come first either way.')}
          modes={MODES}
          footnote={t('Switch any conversation in one click: Take over, or Hand back to AI. Every switch is recorded.')}
        />
        <FeaturesSection
          id="features"
          title={t('Everything your support team needs')}
          description={t('Built around one idea: no reply leaves without being checked.')}
        />
        <SecuritySection id="security" title={t("Careful with your customers' conversations")} facts={SECURITY_FACTS} />
        <PricingSection
          id="pricing"
          title={t('Start free today')}
          description={t('Create your workspace in a minute.')}
          plan={FREE_PLAN}
        />
        <FaqSection id="faq" title={t('Questions, answered')} questions={FAQ_QUESTIONS} />
        <CallToActionBand
          title={t('Give your support team a safety net.')}
          primaryLabel={t('Start free now')}
          primaryTo="/sign-up"
          secondaryLabel={t('See the live demo')}
          secondaryTo="/demo-store"
        />
      </main>
      <PublicFooter />
    </div>
  )
}
