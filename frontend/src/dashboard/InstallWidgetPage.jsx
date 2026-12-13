import { useEffect, useState } from 'react'
import { Code2, ExternalLink } from 'lucide-react'
import { getBusiness, renameBusiness } from '../api/businessApi.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useToast } from '../hooks/useToast.jsx'
import { isStaffManager } from '../utils/staffRoles.js'
import { buildWidgetSnippet, buildWidgetTestUrl } from '../utils/widgetSnippet.js'
import { AppShell } from '../components/layout/AppShell'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { CodeBlock } from '../components/ui/CodeBlock'
import { EmptyState } from '../components/ui/EmptyState'
import { Skeleton } from '../components/ui/Skeleton'
import { TextInput } from '../components/ui/TextInput'
import settingsStyles from './SettingsPage.module.css'
import styles from './InstallWidgetPage.module.css'

const BUSINESS_NAME_MINIMUM_LENGTH = 2
const BUSINESS_NAME_MAXIMUM_LENGTH = 120

// Install widget (#199): the embed code with this business's widget key, a link to try the chat, and the
// business name shown in the chat header. Owners and admins only; the server refuses agents (403) too.
export function InstallWidgetPage() {
  useDocumentTitle('Install widget')
  const { currentUser, setBusinessName } = useCurrentUser()
  const canManage = isStaffManager(currentUser)

  return (
    <AppShell title="Install widget" subtitle="Put the Zenvyro chat on your website.">
      {canManage ? (
        <InstallWidgetContent onRenamed={setBusinessName} />
      ) : (
        <Card>
          <EmptyState
            icon={<Code2 size={24} />}
            title="Only owners and admins can install the widget"
            description="Ask an owner or admin of your business for the embed code."
          />
        </Card>
      )}
    </AppShell>
  )
}

function InstallWidgetContent({ onRenamed }) {
  const { showToast } = useToast()
  const [business, setBusiness] = useState(null)
  const [errorMessage, setErrorMessage] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)

  useEffect(() => {
    let isCancelled = false
    getBusiness()
      .then((businessResponse) => {
        if (!isCancelled) {
          setBusiness(businessResponse.business)
          setErrorMessage('')
        }
      })
      .catch((error) => {
        if (!isCancelled) {
          setErrorMessage(error.message)
        }
      })
    return () => {
      isCancelled = true
    }
  }, [loadAttempt])

  if (errorMessage) {
    return (
      <Card>
        <EmptyState
          icon={<Code2 size={24} />}
          title="The embed code could not be loaded"
          description={errorMessage}
          action={<Button variant="secondary" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>Try again</Button>}
        />
      </Card>
    )
  }

  if (!business) {
    return (
      <div className={settingsStyles.loading} role="status">
        <span className="visuallyHidden">Loading the embed code</span>
        <Skeleton height={220} shape="block" />
        <Skeleton height={140} shape="block" />
      </div>
    )
  }

  const appOrigin = window.location.origin
  const snippetOptions = { appOrigin, widgetKey: business.widgetKey, businessName: business.name }

  const saveName = async (name) => {
    try {
      const renameResponse = await renameBusiness(name)
      setBusiness(renameResponse.business)
      onRenamed(renameResponse.business.name)
      showToast({ tone: 'success', message: 'Business name saved' })
      return true
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
      return false
    }
  }

  return (
    <div className={styles.layout}>
      <Card title="1. Add the code to your website" subtitle="Paste it just before the closing </body> tag of every page where the chat should appear.">
        <CodeBlock code={buildWidgetSnippet(snippetOptions)} label="HTML" />
        <p className={styles.note}>
          Your widget key is <code>{business.widgetKey}</code>. It is public by design: anyone who visits your site can
          see it, and it only lets visitors start a chat with your business.
        </p>
      </Card>

      <Card title="2. Try it" subtitle="Open the chat as your customers will see it, send a message, and answer it from the inbox.">
        <a className={styles.testLink} href={buildWidgetTestUrl(snippetOptions)} target="_blank" rel="noreferrer">
          <ExternalLink size={16} aria-hidden="true" />
          <span>Open a test chat</span>
        </a>
        <p className={styles.note}>
          The setup checklist marks this step done when your first customer conversation arrives.
        </p>
      </Card>

      <BusinessNameCard key={business.name} initialName={business.name} onSave={saveName} />
    </div>
  )
}

// The name visitors see at the top of the chat. Starts again from the saved name after each save (key).
function BusinessNameCard({ initialName, onSave }) {
  const [name, setName] = useState(initialName)
  const [isSaving, setIsSaving] = useState(false)
  const trimmedName = name.trim()
  const isTooShort = trimmedName.length < BUSINESS_NAME_MINIMUM_LENGTH
  const isUnchanged = trimmedName === initialName

  const submitName = async (submitEvent) => {
    submitEvent.preventDefault()
    if (isTooShort || isUnchanged) {
      return
    }
    setIsSaving(true)
    const isSaved = await onSave(trimmedName)
    if (!isSaved) {
      setIsSaving(false)
    }
  }

  return (
    <Card title="Business name" subtitle="Shown to visitors at the top of the chat and used by the AI when it replies.">
      <form className={styles.nameForm} onSubmit={submitName}>
        <TextInput
          label="Name"
          value={name}
          maxLength={BUSINESS_NAME_MAXIMUM_LENGTH}
          onChange={(changeEvent) => setName(changeEvent.target.value)}
          errorMessage={isTooShort && name.length > 0 ? `At least ${BUSINESS_NAME_MINIMUM_LENGTH} characters.` : ''}
        />
        <div>
          <Button type="submit" isLoading={isSaving} disabled={isTooShort || isUnchanged}>
            Save name
          </Button>
        </div>
      </form>
    </Card>
  )
}
