import { t } from '../../../i18n/staffTexts.js'
import {
  SAMPLE_ACTIVITY,
  SAMPLE_ARTICLES,
  SAMPLE_CONVERSATIONS,
  SAMPLE_ORIGIN,
  SAMPLE_RULES,
  sampleNameFor,
} from '../../../home/featureSamples.js'
import { ConversationActivityCard } from '../../inbox/ConversationActivityCard'
import { ConversationListItem } from '../../inbox/ConversationListItem'
import { CustomerOriginCard } from '../../inbox/CustomerOriginCard'
import { SeverityPill } from '../../ui/SeverityPill'
import { MarketingSection } from '../MarketingSection'
import styles from './FeaturesSection.module.css'

// Each panel shows the real component from the app with sample data, so the website stays true to the product.
// The previews are inert: they cannot be focused or clicked, and screen readers get the text above them instead.
function FeaturePanel({ title, description, isWide = false, children }) {
  return (
    <li className={`${styles.panel} ${isWide ? styles.wide : ''}`}>
      <h3 className={styles.title}>{title}</h3>
      <p className={styles.description}>{description}</p>
      <div className={styles.preview} inert aria-hidden="true">
        {children}
      </div>
    </li>
  )
}

export function FeaturesSection({ id, title, description }) {
  return (
    <MarketingSection id={id} title={title} description={description} tone="white">
      <ul className={styles.grid}>
        <FeaturePanel
          isWide
          title={t('Your rules, in plain language')}
          description={t('Owners and admins write them, everyone can read them, and every reply is checked against them.')}
        >
          <ul className={styles.rows}>
            {SAMPLE_RULES.map((rule) => (
              <li key={rule.title} className={styles.row}>
                <span>{rule.title}</span>
                <SeverityPill severity={rule.severity} />
              </li>
            ))}
          </ul>
        </FeaturePanel>
        <FeaturePanel title={t('Know who is writing')} description={t("See the visitor's country, languages and currency at a glance.")}>
          <CustomerOriginCard origin={SAMPLE_ORIGIN} />
        </FeaturePanel>
        <FeaturePanel title={t('One shared inbox')} description={t('Assign, label and filter conversations. New messages arrive live.')}>
          <ul className={styles.rows}>
            {SAMPLE_CONVERSATIONS.map((conversation) => (
              <ConversationListItem key={conversation.id} conversation={conversation} isSelected={false} onSelect={() => {}} />
            ))}
          </ul>
        </FeaturePanel>
        <FeaturePanel title={t('Answers from your knowledge')} description={t('Give the AI your FAQs, return policy and shipping information.')}>
          <ul className={styles.rows}>
            {SAMPLE_ARTICLES.map((article) => (
              <li key={article.title} className={styles.article}>
                <span className={styles.articleTitle}>{article.title}</span>
                <span className={styles.articlePreview}>{article.preview}</span>
              </li>
            ))}
          </ul>
        </FeaturePanel>
        <FeaturePanel title={t('A record of every decision')} description={t('Who took over, who approved what, and when. Settings keep their history too.')}>
          <ConversationActivityCard events={SAMPLE_ACTIVITY} isLoading={false} errorMessage="" nameFor={sampleNameFor} />
        </FeaturePanel>
      </ul>
    </MarketingSection>
  )
}
