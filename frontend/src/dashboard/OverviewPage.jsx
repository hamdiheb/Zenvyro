import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useConversationCounts } from '../hooks/useConversationCounts.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useOnboardingProgress } from '../hooks/useOnboardingProgress.js'
import { readGreeting } from '../utils/dateFormatting.js'
import { isStaffManager } from '../utils/staffRoles.js'
import { StaffPage } from '../components/layout/StaffPage'
import { ConversationCountCards } from '../components/overview/ConversationCountCards'
import { EscalatedConversations } from '../components/overview/EscalatedConversations'
import { OnboardingChecklist } from '../components/overview/OnboardingChecklist'
import styles from './OverviewPage.module.css'

const DISMISSED_STORAGE_KEY = 'zenvyro.onboardingChecklistDismissed'

const CHECKLIST_STEPS = [
  { key: 'brandVoice', title: 'Set your brand voice', description: 'Tell the AI how your business sounds.', to: '/dashboard/settings/ai' },
  { key: 'rule', title: 'Add your first business rule', description: 'A rule the AI and your replies must follow.', to: '/dashboard/rules' },
  { key: 'article', title: 'Add a knowledge article', description: 'What the AI may use to answer customers.', to: '/dashboard/knowledge' },
  { key: 'widget', title: 'Install the chat widget', description: 'Add the chat to your website. Done when your first customer conversation arrives.', to: '/dashboard/install' },
  { key: 'teammate', title: 'Invite a teammate', description: 'Share the inbox with your team.', to: '/dashboard/team' },
]

function readDismissed() {
  try {
    return localStorage.getItem(DISMISSED_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

// Overview: who is waiting for a person, then the conversation counts, then the setup checklist. The KPI change lines, volume chart, AI activity and
// rule hits wait for the analytics endpoint (DESIGN_GUIDELINES.md §11), so they are not shown with made-up numbers.
export function OverviewPage() {
  useDocumentTitle('Overview')
  const { currentUser } = useCurrentUser()
  const firstName = currentUser?.name?.split(' ')[0] || ''
  const canDismiss = isStaffManager(currentUser)
  const [isDismissed, setIsDismissed] = useState(readDismissed)
  const onboardingProgress = useOnboardingProgress()
  const { counts, rating, escalatedConversations, isLoading: isLoadingCounts } = useConversationCounts()
  const navigate = useNavigate()

  const steps = CHECKLIST_STEPS.map((step) => ({ ...step, isDone: onboardingProgress.steps[step.key] ?? null }))
  const isEverythingDone = steps.every((step) => step.isDone === true)
  const showChecklist = !onboardingProgress.isLoading && !isEverythingDone && !isDismissed

  const dismissChecklist = () => {
    setIsDismissed(true)
    try {
      localStorage.setItem(DISMISSED_STORAGE_KEY, 'true')
    } catch {
      // Private mode can block storage; the checklist is then hidden until the next visit.
    }
  }

  const countCards = [
    { key: 'open', label: 'Open conversations', to: '/agent?status=open', count: counts?.open ?? null },
    { key: 'pending', label: 'Pending', to: '/agent?status=pending', count: counts?.pending ?? null },
    { key: 'escalated', label: 'Escalated now', to: '/agent?status=escalated', count: counts?.escalated ?? null },
  ]

  return (
    <StaffPage title={`${readGreeting()}, ${firstName}`} subtitle="Here's what's happening with your support team today.">
      <div className={styles.page}>
        <EscalatedConversations
          conversations={escalatedConversations}
          totalCount={counts?.escalated ?? null}
          isLoading={isLoadingCounts}
          onSelect={(conversationId) => navigate(`/agent/conversations/${conversationId}`)}
        />
        <ConversationCountCards cards={countCards} rating={rating} />
        {showChecklist && <OnboardingChecklist steps={steps} onDismiss={canDismiss ? dismissChecklist : null} />}
      </div>
    </StaffPage>
  )
}
