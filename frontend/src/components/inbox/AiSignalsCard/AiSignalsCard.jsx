import { t } from '../../../i18n/staffTexts.js'
import { Card } from '../../ui/Card'
import { labelForCategory, labelForSentiment } from '../../../utils/aiSignalLabels.js'
import styles from './AiSignalsCard.module.css'

// What the customer wants and in what mood, as the AI read it (#212). Nothing for a chat the AI never answered.
export function AiSignalsCard({ category, sentiment }) {
  if (!category && !sentiment) {
    return null
  }
  return (
    <Card title={t('Read by the AI')} padding="small">
      <dl className={styles.facts}>
        {category && (
          <>
            <dt>{t('Topic')}</dt>
            <dd>{labelForCategory(category)}</dd>
          </>
        )}
        {sentiment && (
          <>
            <dt>{t('Mood')}</dt>
            <dd>{labelForSentiment(sentiment)}</dd>
          </>
        )}
      </dl>
    </Card>
  )
}
