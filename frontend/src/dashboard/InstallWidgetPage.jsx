import { useEffect, useState } from 'react'
import { Code2, ExternalLink } from 'lucide-react'
import {
  getBusiness,
  renameBusiness,
  rotateWidgetKey,
  updateAllowedWidgetOrigins,
  updatePrivacyNoticeUrl,
} from '../api/businessApi.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useToast } from '../hooks/useToast.jsx'
import { isStaffManager } from '../utils/staffRoles.js'
import { buildWidgetSnippet, buildWidgetTestUrl } from '../utils/widgetSnippet.js'
import { formatEuropeanDateTime } from '../utils/dateFormatting.js'
import { StaffPage } from '../components/layout/StaffPage'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { CodeBlock } from '../components/ui/CodeBlock'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { EmptyState } from '../components/ui/EmptyState'
import { Skeleton } from '../components/ui/Skeleton'
import { TagInput } from '../components/ui/TagInput'
import { TextInput } from '../components/ui/TextInput'
import { IdentityVerificationCard } from './IdentityVerificationCard.jsx'
import { ShopConnectionCard } from './ShopConnectionCard.jsx'
import { WidgetAppearanceCard } from './WidgetAppearanceCard.jsx'
import settingsStyles from './SettingsPage.module.css'
import styles from './InstallWidgetPage.module.css'

const BUSINESS_NAME_MINIMUM_LENGTH = 2
const BUSINESS_NAME_MAXIMUM_LENGTH = 120
const ALLOWED_WEBSITES_MAXIMUM_COUNT = 20
const WEBSITE_ADDRESS_MAXIMUM_LENGTH = 200
const PRIVACY_NOTICE_URL_MAXIMUM_LENGTH = 500

// Install widget (#199): the embed code with this business's widget key, a link to try the chat, and the
// business name shown in the chat header. Allowed websites and key replacement (#202), privacy notice (#209).
// Owners and admins only; the server refuses agents (403) too.
export function InstallWidgetPage() {
  useDocumentTitle('Install widget')
  const { currentUser, setBusinessName } = useCurrentUser()
  const canManage = isStaffManager(currentUser)

  return (
    <StaffPage title="Install widget" subtitle="Put the Zenvyro chat on your website.">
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
    </StaffPage>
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
      {business.isOwnerEmailVerified === false && (
        <p className={styles.verificationWarning} role="status">
          The chat will not start on your website until the owner confirms their email address. Look for the link
          we emailed at sign-up, or use &quot;Send the link again&quot; in the yellow banner above.
        </p>
      )}
      <Card title="1. Add the code to your website" subtitle="Paste it just before the closing </body> tag of every page where the chat should appear.">
        <CodeBlock code={buildWidgetSnippet(snippetOptions)} label="HTML" />
        <p className={styles.note}>
          Your widget key is <code>{business.widgetKey}</code>. It is public by design: anyone who visits your site can
          see it, and it only lets visitors start a chat with your business.
        </p>
        <p className={styles.note}>
          The chat speaks each visitor&apos;s browser language (English, Spanish or Catalan). To choose one language for
          everyone, add <code>data-language=&quot;es&quot;</code> (or <code>en</code>, <code>ca</code>) to the code.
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

      {/* Each key starts with its own word: two empty settings must not share a key. */}
      <AllowedWebsitesCard
        key={`websites ${business.allowedWidgetOrigins.join(' ')}`}
        savedOrigins={business.allowedWidgetOrigins}
        onSaved={setBusiness}
      />

      <WidgetAppearanceCard />

      <IdentityVerificationCard />
      <ShopConnectionCard />

      <PrivacyNoticeCard
        key={`privacy ${business.privacyNoticeUrl ?? ''}`}
        savedUrl={business.privacyNoticeUrl ?? ''}
        onSaved={setBusiness}
      />

      <WidgetKeyCard business={business} onRotated={setBusiness} />

      <BusinessNameCard key={`name ${business.name}`} initialName={business.name} onSave={saveName} />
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

// Which websites may run the chat (#202). Empty means any website. Starts again from the saved list after
// each save (key), which the server returns normalised.
function AllowedWebsitesCard({ savedOrigins, onSaved }) {
  const { showToast } = useToast()
  const [origins, setOrigins] = useState(savedOrigins)
  const [errorMessage, setErrorMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const isUnchanged = origins.join(' ') === savedOrigins.join(' ')

  const saveOrigins = async (submitEvent) => {
    submitEvent.preventDefault()
    setIsSaving(true)
    try {
      const updateResponse = await updateAllowedWidgetOrigins(origins)
      onSaved(updateResponse.business)
      showToast({ tone: 'success', message: 'Allowed websites saved' })
    } catch (error) {
      setErrorMessage(error.message)
      setIsSaving(false)
    }
  }

  return (
    <Card
      title="Allowed websites"
      subtitle="Only these websites can run your chat. Leave the list empty to allow any website."
    >
      <form className={styles.nameForm} onSubmit={saveOrigins}>
        <TagInput
          label="Website addresses"
          tags={origins}
          onChange={(nextOrigins) => {
            setOrigins(nextOrigins)
            setErrorMessage('')
          }}
          maximumTags={ALLOWED_WEBSITES_MAXIMUM_COUNT}
          maximumTagLength={WEBSITE_ADDRESS_MAXIMUM_LENGTH}
          errorMessage={errorMessage}
          hint="Type an address like https://shop.example and press Enter. Add each domain you use, for example with and without www."
        />
        <p className={styles.note}>
          The test chat link above always works, because it opens the chat directly instead of inside a website.
        </p>
        <div>
          <Button type="submit" isLoading={isSaving} disabled={isUnchanged}>
            Save websites
          </Button>
        </div>
      </form>
    </Card>
  )
}

// The link to the business's privacy notice in the chat form (#209). Starts again from the saved address after each save
// (key).
function PrivacyNoticeCard({ savedUrl, onSaved }) {
  const { showToast } = useToast()
  const [url, setUrl] = useState(savedUrl)
  const [errorMessage, setErrorMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const saveUrl = async (submitEvent) => {
    submitEvent.preventDefault()
    setIsSaving(true)
    try {
      const updateResponse = await updatePrivacyNoticeUrl(url.trim())
      onSaved(updateResponse.business)
      showToast({ tone: 'success', message: url.trim() ? 'Privacy notice saved' : 'Privacy notice removed' })
    } catch (error) {
      setErrorMessage(error.message)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Card
      title="Privacy notice"
      subtitle="Linked in the chat before a visitor gives their name or email. The chat always says that replies may be written by AI."
    >
      <form className={styles.nameForm} onSubmit={saveUrl} noValidate>
        <TextInput
          label="Address of your privacy notice"
          type="url"
          placeholder="https://shop.example/privacy"
          value={url}
          maxLength={PRIVACY_NOTICE_URL_MAXIMUM_LENGTH}
          onChange={(changeEvent) => {
            setUrl(changeEvent.target.value)
            setErrorMessage('')
          }}
          errorMessage={errorMessage}
          hint="Leave it empty to show no link."
        />
        <div>
          <Button type="submit" isLoading={isSaving} disabled={url.trim() === savedUrl}>
            Save privacy notice
          </Button>
        </div>
      </form>
    </Card>
  )
}

// Replacing the key (#202), for example after it was copied to a website it should not be on. The old key keeps
// working for 7 days so the business can update its own website first.
function WidgetKeyCard({ business, onRotated }) {
  const { showToast } = useToast()
  const [isConfirming, setIsConfirming] = useState(false)
  const [isRotating, setIsRotating] = useState(false)

  const confirmRotate = async () => {
    setIsRotating(true)
    try {
      const rotateResponse = await rotateWidgetKey()
      onRotated(rotateResponse.business)
      showToast({ tone: 'success', message: 'New widget key ready. Update the code on your website.' })
      setIsConfirming(false)
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsRotating(false)
    }
  }

  return (
    <Card title="Widget key" subtitle="Replace the key if your chat appears on websites that are not yours.">
      {business.previousWidgetKeyExpiresAt && (
        <p className={styles.note} role="status">
          Your previous key keeps working until {formatEuropeanDateTime(business.previousWidgetKeyExpiresAt)}. Paste
          the new code from step 1 on your website before then.
        </p>
      )}
      <div>
        <Button variant="secondary" onClick={() => setIsConfirming(true)}>
          Replace widget key
        </Button>
      </div>
      <ConfirmDialog
        isOpen={isConfirming}
        title="Replace the widget key?"
        description="You get a new key and new code at once. The current key keeps working for 7 days, then the chat stops on any website that still uses it. Replacing again before then ends the current key's grace period."
        confirmLabel="Replace key"
        onConfirm={confirmRotate}
        onCancel={() => setIsConfirming(false)}
        isWorking={isRotating}
      />
    </Card>
  )
}
