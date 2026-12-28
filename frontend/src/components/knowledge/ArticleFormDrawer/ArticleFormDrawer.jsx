import { useRef, useState } from 'react'
import { useFocusFirstInvalidField } from '../../../hooks/useFocusFirstInvalidField.js'
import { Trash2 } from 'lucide-react'
import { Button } from '../../ui/Button'
import { CharacterCounter } from '../../ui/CharacterCounter'
import { Drawer } from '../../ui/Drawer'
import { Switch } from '../../ui/Switch'
import { TagInput } from '../../ui/TagInput'
import { TextArea } from '../../ui/TextArea'
import { TextInput } from '../../ui/TextInput'
import styles from './ArticleFormDrawer.module.css'

const TITLE_MAXIMUM_LENGTH = 200
const BODY_MAXIMUM_LENGTH = 20000
const LANGUAGE_PATTERN = /^[a-z]{2}$/

function findArticleFieldErrors({ title, body, language }) {
  /** @type {Record<string, string>} */
  const fieldErrors = {}
  if (!title.trim()) {
    fieldErrors.title = 'Give the article a title.'
  } else if (title.trim().length > TITLE_MAXIMUM_LENGTH) {
    fieldErrors.title = `Title must be at most ${TITLE_MAXIMUM_LENGTH} characters.`
  }
  if (!body.trim()) {
    fieldErrors.body = 'Write the article text. The AI answers from it.'
  } else if (body.trim().length > BODY_MAXIMUM_LENGTH) {
    fieldErrors.body = `Text must be at most ${BODY_MAXIMUM_LENGTH} characters.`
  }
  if (!LANGUAGE_PATTERN.test(language.trim())) {
    fieldErrors.language = 'Use a two-letter lowercase code such as en, es or ca.'
  }
  return fieldErrors
}

// Create or edit one knowledge article. article is null when creating; the page fetches an existing article's
// full text (the list only has a preview) before it opens the drawer, and keys the drawer per opening.
export function ArticleFormDrawer({ article, isOpen, onClose, onSave, onDelete }) {
  const formReference = useRef(null)
  const [formValues, setFormValues] = useState({
    title: article?.title ?? '',
    body: article?.body ?? '',
    tags: article?.tags ?? [],
    language: article?.language ?? 'en',
    isPublic: article?.isPublic ?? false,
  })
  const [fieldErrors, setFieldErrors] = useState(/** @type {Record<string, string>} */ ({}))
  const [failedSubmitCount, setFailedSubmitCount] = useState(0)
  const [isSaving, setIsSaving] = useState(false)
  useFocusFirstInvalidField(formReference, failedSubmitCount)

  const updateField = (fieldName) => (event) => {
    setFormValues((currentValues) => ({ ...currentValues, [fieldName]: event.target.value }))
    setFieldErrors((currentErrors) => ({ ...currentErrors, [fieldName]: '' }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const validationErrors = findArticleFieldErrors(formValues)
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors)
      setFailedSubmitCount((count) => count + 1)
      return
    }
    setIsSaving(true)
    await onSave({
      title: formValues.title.trim(),
      body: formValues.body.trim(),
      tags: formValues.tags,
      language: formValues.language.trim(),
      isPublic: formValues.isPublic,
    })
    setIsSaving(false)
  }

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={article ? 'Edit article' : 'New article'}
      description="The AI uses your articles to answer customers. Write what you would tell a new teammate."
      footer={
        <>
          {article && (
            <Button variant="danger" leadingIcon={<Trash2 size={16} aria-hidden="true" />} onClick={onDelete} disabled={isSaving} className={styles.deleteButton}>
              Delete
            </Button>
          )}
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" form="article-form" isLoading={isSaving}>
            {article ? 'Save changes' : 'Add article'}
          </Button>
        </>
      }
    >
      <form id="article-form" ref={formReference} className={styles.form} onSubmit={handleSubmit} noValidate>
        <TextInput
          label="Title"
          placeholder="Return policy"
          value={formValues.title}
          onChange={updateField('title')}
          errorMessage={fieldErrors.title}
          data-autofocus
        />
        <div>
          <TextArea
            label="Text"
            rows={12}
            placeholder="Customers can return items within 30 days of delivery..."
            value={formValues.body}
            onChange={updateField('body')}
            errorMessage={fieldErrors.body}
          />
          <div className={styles.counter}>
            <CharacterCounter currentLength={formValues.body.length} maximumLength={BODY_MAXIMUM_LENGTH} />
          </div>
        </div>
        <TagInput
          label="Tags"
          tags={formValues.tags}
          onChange={(tags) => setFormValues((currentValues) => ({ ...currentValues, tags }))}
          hint="Up to 20 tags. Press Enter after each one."
        />
        <TextInput
          label="Language"
          value={formValues.language}
          onChange={updateField('language')}
          errorMessage={fieldErrors.language}
          hint="Two letters, for example en, es or ca."
          maxLength={2}
          className={styles.languageField}
        />
        <div>
          <Switch
            label="Public"
            isLabelVisible
            isChecked={formValues.isPublic}
            onChange={(isPublic) => setFormValues((currentValues) => ({ ...currentValues, isPublic }))}
          />
          <p className={styles.publicHint}>
            Visitors can read it in the Help tab of the chat, once that tab is on in the widget settings. The AI uses every article, public or not.
          </p>
        </div>
      </form>
    </Drawer>
  )
}
