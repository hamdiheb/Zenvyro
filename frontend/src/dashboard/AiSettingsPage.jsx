import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { replaceAiSettings } from '../api/businessSettingsApi.js'
import { useAiSettings } from '../hooks/useAiSettings.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useToast } from '../hooks/useToast.jsx'
import { isStaffManager } from '../utils/staffRoles.js'
import { AppShell } from '../components/layout/AppShell'
import { AiSettingsForm } from '../components/settings/AiSettingsForm'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { Skeleton } from '../components/ui/Skeleton'
import styles from './SettingsPage.module.css'

// AI settings: brand voice, modes, Copilot review, escalation rules and model tier, saved as a whole.
// Every save is a new configuration version. Agents can read everything but not change it.
export function AiSettingsPage() {
  useDocumentTitle('AI settings')
  const { currentUser } = useCurrentUser()
  const { showToast } = useToast()
  const { settings, setSettings, isLoading, errorMessage, reloadSettings } = useAiSettings()
  // A new key after each save makes the form start from the saved values again.
  const [formKey, setFormKey] = useState(0)
  const canEdit = isStaffManager(currentUser)

  const saveSettings = async (settingsFields) => {
    try {
      const saveResponse = await replaceAiSettings(settingsFields)
      setSettings(saveResponse.settings)
      setFormKey((key) => key + 1)
      showToast({ tone: 'success', message: `Saved as configuration version ${saveResponse.configVersion.versionNumber}` })
      return saveResponse.settings
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
      if (error.statusCode === 403) {
        reloadSettings()
      }
      return null
    }
  }

  return (
    <AppShell
      title="AI settings"
      subtitle={canEdit ? 'Changes are saved together as a new configuration version.' : 'Only owners and admins can change these settings.'}
    >
      {isLoading && (
        <div className={styles.loading} role="status">
          <span className="visuallyHidden">Loading AI settings</span>
          <Skeleton height={180} shape="block" />
          <Skeleton height={140} shape="block" />
          <Skeleton height={140} shape="block" />
        </div>
      )}
      {!isLoading && errorMessage && (
        <Card>
          <EmptyState
            icon={<Sparkles size={24} />}
            title="The AI settings could not be loaded"
            description={errorMessage}
            action={<Button variant="secondary" onClick={reloadSettings}>Try again</Button>}
          />
        </Card>
      )}
      {!isLoading && settings && <AiSettingsForm key={formKey} settings={settings} canEdit={canEdit} onSave={saveSettings} />}
    </AppShell>
  )
}
