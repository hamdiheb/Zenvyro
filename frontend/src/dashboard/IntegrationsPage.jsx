import { Webhook } from 'lucide-react'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { isStaffManager } from '../utils/staffRoles.js'
import { StaffPage } from '../components/layout/StaffPage'
import { ApiKeysCard } from '../components/integrations/ApiKeysCard'
import { WebhooksCard } from '../components/integrations/WebhooksCard'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import styles from './IntegrationsPage.module.css'

// API keys and webhooks (#240). Owners and admins only.
export function IntegrationsPage() {
  useDocumentTitle('API and webhooks')
  const { currentUser } = useCurrentUser()
  return (
    <StaffPage title="API and webhooks" subtitle="Connect Zenvyro to your own systems. This part needs a developer.">
      {isStaffManager(currentUser) ? (
        <div className={styles.cards}>
          <ApiKeysCard />
          <WebhooksCard />
        </div>
      ) : (
        <Card>
          <EmptyState
            icon={<Webhook size={24} />}
            title="Only owners and admins can manage this"
            description="Ask an owner or admin if you need an API key or a webhook."
          />
        </Card>
      )}
    </StaffPage>
  )
}
