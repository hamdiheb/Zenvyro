import { Fragment, useEffect, useRef, useState } from 'react'
import { Check, PenLine, RotateCcw, SendHorizontal, ShieldCheck, Sparkles, Trash2, XCircle } from 'lucide-react'
import { usePrefersReducedMotion } from '../../../hooks/usePrefersReducedMotion.js'
import {
  BROKEN_RULE_INDEXES,
  EXAMPLE_RULES,
  EXAMPLE_VERDICTS,
  RISKY_AGENT_DRAFT,
  RISKY_PHRASES,
  SUGGESTED_REPLY,
} from '../../../home/ruleEnforcementExample.js'
import { Button } from '../../ui/Button'
import { Spinner } from '../../ui/Spinner'
import { VerdictBadge } from '../../inbox/VerdictBadge'
import { WordDiff } from '../../inbox/WordDiff'
import { MarketingSection } from '../MarketingSection'
import styles from './RuleEnforcementShowcaseSection.module.css'

const REVIEW_DURATION_MILLISECONDS = 1100
const AUTO_REVIEW_VISIBLE_RATIO = 0.4
const PREVIEW_NOTE = 'This is a preview. Create a free workspace to review replies against your own rules.'

// Splits the draft so each risky phrase can be underlined.
function splitDraftAroundRiskyPhrases(draftText) {
  const phrasePattern = new RegExp(`(${RISKY_PHRASES.join('|')})`, 'g')
  return draftText.split(phrasePattern).filter(Boolean)
}

// The home page's signature section (DESIGN_GUIDELINES.md §4.6): the agent's risky draft is reviewed
// against the business rules, then the AI suggestion appears with a word diff. The review runs on click,
// or once by itself when the section scrolls into view. With reduced motion it starts in its final state.
export function RuleEnforcementShowcaseSection({ id, eyebrow, title, description, caption }) {
  const prefersReducedMotion = usePrefersReducedMotion()
  const [reviewStage, setReviewStage] = useState(prefersReducedMotion ? 'reviewed' : 'draft')
  const [previewNote, setPreviewNote] = useState('')
  const showcaseReference = useRef(null)
  const hasAutoReviewedReference = useRef(false)

  const startReview = () => {
    hasAutoReviewedReference.current = true
    setPreviewNote('')
    if (prefersReducedMotion) {
      setReviewStage('reviewed')
      return
    }
    setReviewStage('reviewing')
  }

  useEffect(() => {
    if (reviewStage !== 'reviewing') {
      return undefined
    }
    const reviewTimer = setTimeout(() => setReviewStage('reviewed'), REVIEW_DURATION_MILLISECONDS)
    return () => clearTimeout(reviewTimer)
  }, [reviewStage])

  useEffect(() => {
    const showcaseElement = showcaseReference.current
    if (!showcaseElement || prefersReducedMotion || !('IntersectionObserver' in window)) {
      return undefined
    }
    const visibilityObserver = new IntersectionObserver(
      ([showcaseEntry]) => {
        if (showcaseEntry.isIntersecting && !hasAutoReviewedReference.current) {
          hasAutoReviewedReference.current = true
          setReviewStage((currentStage) => (currentStage === 'draft' ? 'reviewing' : currentStage))
          visibilityObserver.disconnect()
        }
      },
      { threshold: AUTO_REVIEW_VISIBLE_RATIO },
    )
    visibilityObserver.observe(showcaseElement)
    return () => visibilityObserver.disconnect()
  }, [prefersReducedMotion])

  const isReviewed = reviewStage === 'reviewed'
  const draftParts = splitDraftAroundRiskyPhrases(RISKY_AGENT_DRAFT)

  return (
    <MarketingSection id={id} eyebrow={eyebrow} title={title} description={description} tone="tinted">
      <div className={styles.showcase} ref={showcaseReference}>
        <aside className={styles.rulesCard} aria-label="Your rules">
          <h3 className={styles.cardTitle}>
            <ShieldCheck size={18} aria-hidden="true" />
            Your rules
          </h3>
          <ul className={styles.rules}>
            {EXAMPLE_RULES.map((rule, ruleIndex) => {
              const isBroken = isReviewed && BROKEN_RULE_INDEXES.includes(ruleIndex)
              return (
                <li key={rule} className={`${styles.rule} ${isBroken ? styles.ruleBroken : ''}`}>
                  <span className={styles.ruleIcon} aria-hidden="true">
                    {isBroken ? <XCircle size={14} /> : <Check size={14} />}
                  </span>
                  <span className={styles.ruleText}>{rule}</span>
                  {isBroken && <span className={styles.ruleTag}>Broken</span>}
                </li>
              )
            })}
          </ul>
        </aside>

        <div className={styles.workspace}>
          <div className={styles.draftBlock}>
            <p className={styles.blockLabel}>
              <PenLine size={14} aria-hidden="true" />
              Agent draft
            </p>
            <p className={styles.draftBubble}>
              {draftParts.map((draftPart, partIndex) =>
                RISKY_PHRASES.includes(draftPart) ? (
                  <mark key={partIndex} className={`${styles.riskyPhrase} ${isReviewed ? styles.riskyPhraseFlagged : ''}`}>
                    {draftPart}
                  </mark>
                ) : (
                  <Fragment key={partIndex}>{draftPart}</Fragment>
                ),
              )}
            </p>
          </div>

          {reviewStage === 'draft' && (
            <div className={styles.reviewAction}>
              <Button size="large" leadingIcon={<ShieldCheck size={18} aria-hidden="true" />} onClick={startReview}>
                Review
              </Button>
            </div>
          )}

          {reviewStage === 'reviewing' && (
            <div className={styles.reviewing}>
              <Spinner size={18} label="Reviewing the draft" />
              <span>Checking grammar, your rules and your brand tone…</span>
            </div>
          )}

          <div aria-live="polite">
            {isReviewed && (
              <div className={styles.result}>
                <div className={styles.verdicts}>
                  <VerdictBadge category="Grammar" verdict={EXAMPLE_VERDICTS.grammar} />
                  <VerdictBadge category="Business policy" verdict={EXAMPLE_VERDICTS.policy} />
                  <VerdictBadge category="Brand tone" verdict={EXAMPLE_VERDICTS.tone} />
                </div>

                <div className={styles.suggestion}>
                  <p className={styles.suggestionLabel}>
                    <Sparkles size={14} aria-hidden="true" />
                    Suggested by Zenvyro AI
                  </p>
                  <WordDiff originalText={RISKY_AGENT_DRAFT} suggestedText={SUGGESTED_REPLY} className={styles.suggestionText} />
                </div>

                <div className={styles.actions}>
                  <Button leadingIcon={<SendHorizontal size={16} aria-hidden="true" />} onClick={() => setPreviewNote(PREVIEW_NOTE)}>
                    Approve and send
                  </Button>
                  <Button
                    variant="secondary"
                    leadingIcon={<PenLine size={16} aria-hidden="true" />}
                    onClick={() => setPreviewNote(PREVIEW_NOTE)}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    leadingIcon={<Trash2 size={16} aria-hidden="true" />}
                    onClick={() => setPreviewNote(PREVIEW_NOTE)}
                  >
                    Discard
                  </Button>
                  <button type="button" className={styles.replayButton} onClick={startReview}>
                    <RotateCcw size={14} aria-hidden="true" />
                    Run again
                  </button>
                </div>
                {previewNote && <p className={styles.previewNote}>{previewNote}</p>}
              </div>
            )}
          </div>
          <p className={styles.caption}>{caption}</p>
        </div>
      </div>
    </MarketingSection>
  )
}
