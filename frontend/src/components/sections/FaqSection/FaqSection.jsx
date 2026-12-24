import { Accordion } from '../../ui/Accordion'
import { MarketingSection } from '../MarketingSection'

// questions: [{ id, question, answer }]. One open at a time, keyboard accessible (see Accordion).
export function FaqSection({ id, title, questions }) {
  const accordionItems = questions.map((faq) => ({ id: faq.id, title: faq.question, content: faq.answer }))
  return (
    <MarketingSection id={id} title={title} tone="white" layout="split">
      <Accordion items={accordionItems} />
    </MarketingSection>
  )
}
