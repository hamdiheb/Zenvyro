import { ArrowRight, BotOff, Handshake, Shuffle } from 'lucide-react'
import { HOME_DOCUMENT_TITLE, useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { PublicNavbar } from '../components/layout/PublicNavbar'
import { HeroSection } from '../components/sections/HeroSection'
import { HeroProductPreview } from '../components/sections/HeroProductPreview'
import { TrustStripSection } from '../components/sections/TrustStripSection'
import { ProblemSection } from '../components/sections/ProblemSection'
import { TwoModesSection } from '../components/sections/TwoModesSection'
import { RuleEnforcementShowcaseSection } from '../components/sections/RuleEnforcementShowcaseSection'
import { ButtonLink } from '../components/ui/Button'
import { PUBLIC_SECTION_LINKS } from './publicNavigationLinks.js'
import styles from './HomePage.module.css'

// Customer logos stay out until they are real and consented ([TO CONFIRM], DESIGN_GUIDELINES.md §4.3).
const CUSTOMER_LOGOS = []

const PROBLEMS = [
  {
    title: 'Agents make promises under pressure.',
    description: '"Refund tomorrow", "arrives Monday": one sentence can cost money or trust.',
    icon: Handshake,
  },
  {
    title: 'Chatbots go off script.',
    description: 'A generic AI does not know your refund policy.',
    icon: BotOff,
  },
  {
    title: 'Brand voice drifts.',
    description: 'Ten agents write in ten styles.',
    icon: Shuffle,
  },
]

// AI Autopilot replies land with issue #44, so the panel says so instead of claiming it works today.
const MODES = [
  {
    value: 'ai',
    name: 'AI Autopilot',
    tag: 'Coming soon',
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

// The public landing page (DESIGN_GUIDELINES.md §4). Sections are components in components/sections.
export function HomePage() {
  useDocumentTitle(HOME_DOCUMENT_TITLE, { isExact: true })

  return (
    <div className={styles.page}>
      <PublicNavbar links={PUBLIC_SECTION_LINKS} />
      <main>
        <HeroSection
          id="product"
          variant="product"
          eyebrow="AI customer support with business rule enforcement"
          title="Every reply on brand. Every promise on policy."
          description="Zenvyro answers your customers with AI, and checks every message your team writes before it is sent. Grammar, tone and your business rules, in one review."
          action={
            <ButtonLink to="/sign-up" size="large" trailingIcon={<ArrowRight size={18} aria-hidden="true" />}>
              Start free now
            </ButtonLink>
          }
          secondaryAction={
            <ButtonLink to="/demo-store" variant="secondary" size="large">
              See the live demo
            </ButtonLink>
          }
          note="Free during early access. No credit card."
          illustration={<HeroProductPreview />}
        />
        <TrustStripSection
          statement="Built for support teams who cannot afford a wrong promise."
          customerLogos={CUSTOMER_LOGOS}
        />
        <ProblemSection
          id="problem"
          eyebrow="The problem"
          title="One wrong sentence can cost you a customer"
          problems={PROBLEMS}
        />
        <TwoModesSection
          id="how-it-works"
          eyebrow="How it works"
          title="Two modes, one safety net"
          description="Let the AI handle routine questions, or keep a person on every reply. Either way, your rules come first."
          modes={MODES}
          footnote="Switch any conversation between modes in one click: Take over or Hand back to AI. Every switch is recorded."
        />
        <RuleEnforcementShowcaseSection
          id="rule-enforcement"
          eyebrow="Rule enforcement"
          title="See a risky reply get caught"
          description="An agent writes under pressure. Zenvyro checks the draft against your rules before the customer sees it."
          caption="The AI keeps the agent's intent and removes the promise you cannot keep."
        />
      </main>
    </div>
  )
}
