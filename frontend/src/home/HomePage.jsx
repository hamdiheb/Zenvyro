import { HOME_DOCUMENT_TITLE, useDocumentTitle } from '../hooks/useDocumentTitle.js'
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
    name: 'AI Autopilot',
    summary: 'The AI answers routine questions within your rules.',
    steps: [
      'Customer asks',
      'AI understands the request',
      'AI searches your knowledge base',
      'AI checks your business rules',
      'AI replies',
    ],
    finalStep: 'Escalates to a person when it is not sure',
  },
  {
    value: 'human',
    name: 'Human Copilot',
    summary: 'Your agents write, Zenvyro reviews before anything is sent.',
    steps: [
      'Customer asks',
      'Agent writes a draft',
      'Zenvyro reviews grammar, policy and tone',
      'Agent approves, edits or discards',
    ],
    finalStep: 'Only the approved reply is sent',
  },
]

// Only what is true in the code. No certifications until legally confirmed ([TO CONFIRM]).
const SECURITY_FACTS = [
  {
    title: 'Your data stays yours',
    description: "Each business's data is isolated. Every query is scoped to the business, enforced by the database.",
  },
  { title: 'Secure staff sessions', description: 'Staff sessions use secure, HttpOnly cookies.' },
  {
    title: 'An audit trail you can read',
    description: 'Every mode, status and assignment change is recorded in an append-only audit trail.',
  },
  {
    title: 'No unapproved replies',
    description: 'Nothing a human agent writes reaches a customer without approval in Human Copilot mode.',
  },
]

// Only what exists today. No prices: there is no billing in the product.
const FREE_PLAN = {
  priceLine: 'Free during early access',
  included: [
    'Website chat widget',
    'Shared inbox with assignment and labels',
    'Human Copilot review and approval',
    'Business rules and knowledge base',
    'Team members with roles',
    'Audit trail',
  ],
  ctaLabel: 'Start free now',
  ctaTo: '/sign-up',
  footnote: 'Usage limits may apply during early access.',
}

const FAQ_QUESTIONS = [
  {
    id: 'unseen-messages',
    question: 'Does the AI send messages without my team seeing them?',
    answer:
      'In Human Copilot mode, never. In AI Autopilot mode the AI replies within your rules and escalates when it is unsure.',
  },
  {
    id: 'skip-review',
    question: 'Can an agent skip the review?',
    answer:
      'Only if your business allows it, and only when the review could not run. Every skipped review is recorded.',
  },
  {
    id: 'add-chat',
    question: 'How do I add the chat to my website?',
    answer: 'Add one script tag. You will find it on the Install widget page in your dashboard.',
  },
  {
    id: 'switch-modes',
    question: 'Can I switch a conversation between AI and a person?',
    answer: 'Yes. Use Take over to write the replies yourself, and Hand back to AI to give the conversation back.',
  },
  {
    id: 'ai-knowledge',
    question: 'What does the AI know about my business?',
    answer: 'Only your knowledge base, your rules and your settings.',
  },
  { id: 'free', question: 'Is it really free?', answer: 'Yes, during early access.' },
]

// The public landing page (DESIGN_GUIDELINES.md §4). Sections are components in components/sections.
export function HomePage() {
  useDocumentTitle(HOME_DOCUMENT_TITLE, { isExact: true })

  return (
    <div className={styles.page}>
      <PublicNavbar links={PUBLIC_SECTION_LINKS} />
      <main>
        <CorrectionHeroSection
          id="product"
          titleLines={['Every reply on brand.', 'Every promise on policy.']}
          description="Zenvyro answers your customers with AI, and checks every message your team writes before it is sent: grammar, tone and your business rules, in one review."
          actions={
            <>
              <ButtonLink to="/sign-up" size="large">
                Start free now
              </ButtonLink>
              <ButtonLink to="/demo-store" variant="secondary" size="large">
                See the live demo
              </ButtonLink>
            </>
          }
          note="Free during early access. No credit card."
        />
        <TwoModesSection
          id="how-it-works"
          title="Two ways to answer, one set of rules"
          description="Let the AI handle routine questions, or keep a person on every reply. Your rules come first either way."
          modes={MODES}
          footnote="Switch any conversation in one click: Take over, or Hand back to AI. Every switch is recorded."
        />
        <FeaturesSection
          id="features"
          title="Everything your support team needs"
          description="Built around one idea: no reply leaves without being checked."
        />
        <SecuritySection id="security" title="Careful with your customers' conversations" facts={SECURITY_FACTS} />
        <PricingSection
          id="pricing"
          title="Start free today"
          description="Create your workspace in a minute."
          plan={FREE_PLAN}
        />
        <FaqSection id="faq" title="Questions, answered" questions={FAQ_QUESTIONS} />
        <CallToActionBand
          title="Give your support team a safety net."
          primaryLabel="Start free now"
          primaryTo="/sign-up"
          secondaryLabel="See the live demo"
          secondaryTo="/demo-store"
        />
      </main>
      <PublicFooter />
    </div>
  )
}
