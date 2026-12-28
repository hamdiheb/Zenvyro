import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { t } from '../i18n/staffTexts.js'
import { replaceAiSettings } from '../api/businessSettingsApi.js'
import { useAiSettings } from '../hooks/useAiSettings.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useToast } from '../hooks/useToast.jsx'
import { isStaffManager } from '../utils/staffRoles.js'
import { StaffPage } from '../components/layout/StaffPage'
import { AiSettingsForm } from '../components/settings/AiSettingsForm'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { Skeleton } from '../components/ui/Skeleton'
import styles from './SettingsPage.module.css'

// AI settings: brand voice, modes, Copilot review, escalation rules and model tier, saved as a whole.
// Every save is a new configuration version. Agents can read everything but not change it.
export function AiSettingsPage() {
  useDocumentTitle(t('AI settings'))
  const { currentUser } = useCurrentUser()
  const { showToast } = useToast()
  const { settings, setSettings, isLoading, errorMessage, reloadSettings } = useAiSettings()
  // A new key after each save makes the form start from the saved values again.
  const [formKey, setFormKey] = useState(0)
  // Someone else saved since this form was loaded (#194). The draft stays so nothing typed is lost.
  const [hasConflict, setHasConflict] = useState(false)
  const canEdit = isStaffManager(currentUser)

  const loadTheirChanges = () => {
    setHasConflict(false)
    reloadSettings()
  }

  const saveSettings = async (settingsFields) => {
    try {
      const saveResponse = await replaceAiSettings(settingsFields, { baseUpdatedAt: settings?.updatedAt ?? null })
      setSettings(saveResponse.settings)
      setHasConflict(false)
      setFormKey((key) => key + 1)
      showToast({ tone: 'success', message: t('Saved as configuration version {{versionNumber}}', { versionNumber: saveResponse.configVersion.versionNumber }) })
      return saveResponse.settings
    } catch (error) {
      if (error.statusCode === 409) {
        setHasConflict(true)
        return null
      }
      showToast({ tone: 'error', message: error.message })
      if (error.statusCode === 403) {
        reloadSettings()
      }
      return null
    }
  }

  return (
    <StaffPage
      title={t('AI settings')}
      subtitle={canEdit ? t('Changes are saved together as a new configuration version.') : t('Only owners and admins can change these settings.')}
    >
      {isLoading && (
        <div className={styles.loading} role="status">
          <span className="visuallyHidden">{t('Loading AI settings')}</span>
          <Skeleton height={180} shape="block" />
          <Skeleton height={140} shape="block" />
          <Skeleton height={140} shape="block" />
        </div>
      )}
      {!isLoading && errorMessage && (
        <Card>
          <EmptyState
            icon={<Sparkles size={24} />}
            title={t('The AI settings could not be loaded')}
            description={errorMessage}
            action={<Button variant="secondary" onClick={reloadSettings}>{t('Try again')}</Button>}
          />
        </Card>
      )}
      {hasConflict && (
        <div className={styles.conflictNotice} role="alert">
          <p>
            {t('Someone else saved the AI settings while you were editing, so your changes were not saved. Load their version, then make your changes again.')}
          </p>
          <Button variant="secondary" size="small" onClick={loadTheirChanges}>
            {t('Load their changes')}
          </Button>
        </div>
      )}
      {!isLoading && settings && (
        // The key also changes when freshly loaded settings arrive, so the form starts from them.
        <AiSettingsForm
          key={`${formKey}-${settings.updatedAt ?? 'defaults'}`}
          settings={settings}
          canEdit={canEdit}
          onSave={saveSettings}
        />
      )}
    </StaffPage>
  )
}
