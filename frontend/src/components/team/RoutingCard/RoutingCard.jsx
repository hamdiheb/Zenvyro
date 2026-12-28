import { useEffect, useState } from 'react'
import { t } from '../../../i18n/staffTexts.js'
import { getRouting, saveRouting } from '../../../api/teamsApi.js'
import { useToast } from '../../../hooks/useToast.jsx'
import { Card } from '../../ui/Card'
import { Select } from '../../ui/Select'
import { Switch } from '../../ui/Switch'
import styles from './RoutingCard.module.css'

// Automatic assignment (#230), for owners and admins. Each change is saved at once. teams must be
// loaded: after its team is deleted, the setting is everyone again, here as on the server.
export function RoutingCard({ teams }) {
  const { showToast } = useToast()
  const [routing, setRouting] = useState(null)
  const [errorMessage, setErrorMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    let isCancelled = false
    getRouting()
      .then((response) => !isCancelled && setRouting(response.routing))
      .catch((error) => !isCancelled && setErrorMessage(error.message))
    return () => {
      isCancelled = true
    }
  }, [])

  const defaultTeamId = teams.some(({ id }) => id === routing?.defaultTeamId) ? routing.defaultTeamId : null

  const save = async (changes) => {
    setIsSaving(true)
    try {
      const response = await saveRouting({ autoAssign: routing.autoAssign, defaultTeamId, ...changes })
      setRouting(response.routing)
      showToast({ tone: 'success', message: t('Automatic assignment saved.') })
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsSaving(false)
    }
  }

  if (!routing && !errorMessage) {
    return null
  }

  const teamOptions = [{ value: '', label: t('Everyone') }, ...teams.map(({ id, name }) => ({ value: id, label: name }))]

  return (
    <Card title={t('Automatic assignment')} className={styles.card}>
      {errorMessage ? (
        <p className={styles.note}>{t('This setting could not be loaded. {{errorMessage}}', { errorMessage })}</p>
      ) : (
        <div className={styles.content}>
          <p className={styles.note}>
            {t('When a conversation needs a person, it goes to the next teammate in turn. Only people who used Zenvyro in the last 30 minutes get one. When nobody is there, it stays unassigned.')}
          </p>
          <Switch
            label={t('Assign conversations automatically')}
            isLabelVisible
            isChecked={routing.autoAssign}
            onChange={(autoAssign) => save({ autoAssign })}
            disabled={isSaving}
          />
          {routing.autoAssign && (
            <div className={styles.field}>
              <span className={styles.fieldLabel} aria-hidden="true">
                {t('Conversations without a team go to')}
              </span>
              <Select
                label={t('Conversations without a team go to')}
                options={teamOptions}
                value={defaultTeamId ?? ''}
                onChange={(teamId) => save({ defaultTeamId: teamId || null })}
                disabled={isSaving}
              />
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
