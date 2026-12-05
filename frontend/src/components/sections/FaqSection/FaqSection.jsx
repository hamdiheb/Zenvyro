import { Accordion } from '../../ui/Accordion'
import { MarketingSection } from '../MarketingSection'
import styles from './FaqSection.module.css'

// questions: [{ id, question, answer }]. One open at a time, keyboard accessible (see Accordion).
export function FaqSection({ id, eyebrow, title, questions }) {
  const accordionItems = questions.map((faq) => ({ id: faq.id, title: faq.question, content: faq.answer }))
  return (
    <MarketingSection id={id} eyebrow={eyebrow} title={title} tone="plain">
      <Accordion items={accordionItems} className={styles.accordion} />
    </MarketingSection>
  )
}
