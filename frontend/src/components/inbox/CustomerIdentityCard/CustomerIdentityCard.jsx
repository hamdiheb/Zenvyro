import { BadgeCheck, CircleHelp } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { Card } from '../../ui/Card'
import styles from './CustomerIdentityCard.module.css'

// Whether the customer's own website vouched for who they are (#217): their id was signed when the chat started.
// Name and email are what the visitor or the website typed, and are not proof of anything.
export function CustomerIdentityCard({ isVerified, externalId }) {
  return (
    <Card title={t('Customer identity')} padding="small">
      {isVerified ? (
        <div className={styles.row}>
          <BadgeCheck size={18} className={styles.verified} aria-hidden="true" />
          <div>
            <p className={styles.headline}>{t('Verified by the website')}</p>
            <p className={styles.note}>
              {t("Signed in on the business's website")}{externalId ? <>, {t('customer id')} <code>{externalId}</code></> : ''}.
            </p>
          </div>
        </div>
      ) : (
        <div className={styles.row}>
          <CircleHelp size={18} className={styles.unverified} aria-hidden="true" />
          <div>
            <p className={styles.headline}>{t('Not verified')}</p>
            <p className={styles.note}>{t('The name and email were typed by the visitor. Do not share account or order details.')}</p>
          </div>
        </div>
      )}
    </Card>
  )
}
