import {
  ArrowRight,
  BookOpen,
  BotOff,
  Handshake,
  History,
  Inbox,
  Lock,
  MapPin,
  ShieldCheck,
  Shuffle,
  Sparkles,
  UserCheck,
  UserCog,
  UsersRound,
  Workflow,
  FileClock,
  MessageCircle,
  ScrollText,
  CheckCheck,
  Database,
} from 'lucide-react'
import { HOME_DOCUMENT_TITLE, useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { PublicNavbar } from '../components/layout/PublicNavbar'
import { HeroSection } from '../components/sections/HeroSection'
import { HeroProductPreview } from '../components/sections/HeroProductPreview'
import { TrustStripSection } from '../components/sections/TrustStripSection'
import { ProblemSection } from '../components/sections/ProblemSection'
import { TwoModesSection } from '../components/sections/TwoModesSection'
import { RuleEnforcementShowcaseSection } from '../components/sections/RuleEnforcementShowcaseSection'
import { FeatureGridSection } from '../components/sections/FeatureGridSection'
import { RolesSection } from '../components/sections/RolesSection'
import { SecuritySection } from '../components/sections/SecuritySection'
import { PricingSection } from '../components/sections/PricingSection'
import { FaqSection } from '../components/sections/FaqSection'
import { CallToActionBand } from '../components/sections/CallToActionBand'
import { PublicFooter } from '../components/layout/PublicFooter'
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

// Every card maps to something the backend does today. Autopilot is marked until #44 ships.
const FEATURES = [
  { title: 'Business rules', description: 'Write your policies in plain language. Every reply is checked against them.', icon: Workflow },
  { title: 'Approval before send', description: 'Agents approve every AI-reviewed reply. Nothing slips through.', icon: CheckCheck },
  {
    title: 'AI Autopilot with escalation',
    description: 'The AI answers routine questions and hands hard ones to your team.',
    icon: Sparkles,
    tag: 'Coming soon',
  },
  { title: 'Knowledge base', description: 'Give the AI your FAQs, return policy and shipping info.', icon: BookOpen },
  { title: 'Shared inbox', description: 'Mine, Unassigned and All views, labels, assignment, live updates.', icon: Inbox },
  { title: 'Know your customer', description: "See the visitor's country, languages and currency at a glance.", icon: MapPin },
  { title: 'Full audit trail', description: 'Who took over, who handed back, who approved what, and when.', icon: ScrollText },
  { title: 'Versioned AI settings', description: 'Every change to rules and tone is saved as a version you can review.', icon: History },
  { title: 'Team roles', description: 'Owners, admins and agents, invited by link.', icon: UsersRound },
]

const ROLES = [
  {
    title: 'Owners and admins',
    icon: UserCog,
    points: [
      'Set the brand voice and your rules',
      'Decide who may hand conversations back to AI',
      'Review the configuration history',
    ],
  },
  {
    title: 'Agents',
    icon: UserCheck,
    points: ['A fast inbox with live updates', 'A review that catches mistakes before they are sent', 'One-click takeover'],
  },
  {
    title: 'Your customers',
    icon: MessageCircle,
    points: ['A clean chat widget on your site', 'Quick and correct answers', 'No risky promises'],
  },
]

// Only what is true in the code. No certifications until legally confirmed ([TO CONFIRM]).
const SECURITY_FACTS = [
  {
    title: 'Your data stays yours',
    description: "Each business's data is isolated. Every query is scoped to the business, enforced by the database.",
    icon: Database,
  },
  { title: 'Secure staff sessions', description: 'Staff sessions use secure, HttpOnly cookies.', icon: Lock },
  {
    title: 'An audit trail you can read',
    description: 'Every mode, status and assignment change is recorded in an append-only audit trail.',
    icon: FileClock,
  },
  {
    title: 'No unapproved replies',
    description: 'Nothing a human agent writes reaches a customer without approval in Human Copilot mode.',
    icon: ShieldCheck,
  },
]

// Only what exists today. No prices: there is no billing in the product.
const FREE_PLAN = {
  name: 'Free',
  badge: 'Early access',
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
        <FeatureGridSection
          id="features"
          eyebrow="Features"
          title="Everything your support team needs"
          description="Built around one idea: no reply leaves without being checked."
          features={FEATURES}
        />
        <RolesSection
          id="team"
          eyebrow="Your whole team"
          title="Built for your whole team"
          roles={ROLES}
        />
        <SecuritySection
          id="security"
          eyebrow="Security and trust"
          title="Careful with your customers' conversations"
          facts={SECURITY_FACTS}
        />
        <PricingSection
          id="pricing"
          eyebrow="Pricing"
          title="Start free today"
          description="Zenvyro is free while we are in early access. Create your workspace in a minute."
          plan={FREE_PLAN}
        />
        <FaqSection id="faq" eyebrow="FAQ" title="Questions, answered" questions={FAQ_QUESTIONS} />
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
