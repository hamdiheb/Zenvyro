import { useEffect, useState } from 'react'
import { connectShop, disconnectShop, getShopConnection } from '../api/businessApi.js'
import { useToast } from '../hooks/useToast.jsx'
import { formatEuropeanDate } from '../utils/dateFormatting.js'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { PasswordInput } from '../components/ui/PasswordInput'
import { SkeletonRows } from '../components/ui/Skeleton'
import { TextInput } from '../components/ui/TextInput'
import styles from './ShopConnectionCard.module.css'

// The online shop (#218): connect a Shopify store with an Admin API access token, so the team sees a verified
// customer's orders and the AI can answer about them. The token is sent once and is never shown again.
export function ShopConnectionCard() {
  const { showToast } = useToast()
  const [shop, setShop] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [shopDomain, setShopDomain] = useState('')
  const [token, setToken] = useState('')
  const [formError, setFormError] = useState('')
  const [isWorking, setIsWorking] = useState(false)
  const [isConfirmingRemoval, setIsConfirmingRemoval] = useState(false)
  const [isEditing, setIsEditing] = useState(false)

  useEffect(() => {
    let isCancelled = false
    getShopConnection()
      .then((response) => !isCancelled && setShop(response.shop))
      .catch((error) => !isCancelled && setLoadError(error.message))
    return () => {
      isCancelled = true
    }
  }, [])

  const submit = async (event) => {
    event.preventDefault()
    setFormError('')
    setIsWorking(true)
    try {
      const response = await connectShop({ shopDomain, token })
      setShop(response.shop)
      setToken('')
      setIsEditing(false)
      showToast({ tone: 'success', message: 'Your shop is connected.' })
    } catch (error) {
      setFormError(error.message)
    } finally {
      setIsWorking(false)
    }
  }

  const remove = async () => {
    setIsWorking(true)
    try {
      await disconnectShop()
      setShop({ ...shop, isConnected: false, provider: null, shopDomain: null })
      setIsConfirmingRemoval(false)
      showToast({ tone: 'success', message: 'Your shop is disconnected.' })
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsWorking(false)
    }
  }

  const form = (
    <form className={styles.form} onSubmit={submit}>
      <TextInput
        label="Shop address"
        value={shopDomain}
        onChange={(event) => setShopDomain(event.target.value)}
        placeholder="your-shop.myshopify.com"
        autoComplete="off"
        required
      />
      <PasswordInput
        label="Admin API access token"
        value={token}
        onChange={(event) => setToken(event.target.value)}
        autoComplete="off"
        hint="Create a custom app in your Shopify admin with the read_orders permission, and paste its Admin API access token."
        errorMessage={formError}
        required
      />
      <div className={styles.actions}>
        <Button type="submit" isLoading={isWorking}>
          Connect shop
        </Button>
        {isEditing && (
          <Button variant="ghost" onClick={() => setIsEditing(false)}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  )

  let body
  if (loadError) {
    body = <p className={styles.errorText} role="alert">{loadError}</p>
  } else if (!shop) {
    body = <SkeletonRows />
  } else if (!shop.isAvailable) {
    body = <p className={styles.note}>Connecting a shop is not switched on on this server yet. Ask whoever runs Zenvyro to set it up.</p>
  } else if (shop.isConnected && !isEditing) {
    body = (
      <>
        <p className={styles.note} role="status">
          Connected to <strong>{shop.shopDomain}</strong> since {formatEuropeanDate(shop.connectedAt)}. Orders show in the inbox, and
          only for customers your website has verified.
        </p>
        <div className={styles.actions}>
          <Button variant="secondary" onClick={() => setIsEditing(true)}>
            Replace token
          </Button>
          <Button variant="ghost" onClick={() => setIsConfirmingRemoval(true)}>
            Disconnect
          </Button>
        </div>
      </>
    )
  } else {
    body = (
      <>
        <p className={styles.note}>
          Needs signed customer identity (above) with the Shopify customer id as the customer id. Without it, orders are not shown.
        </p>
        {form}
      </>
    )
  }

  return (
    <Card title="Online shop" subtitle="Show a customer's orders to your team and let the AI answer about them.">
      <div className={styles.content}>{body}</div>
      <ConfirmDialog
        isOpen={isConfirmingRemoval}
        title="Disconnect the shop?"
        description="The stored token is deleted. Orders stop showing in the inbox and the AI stops using them."
        confirmLabel="Disconnect"
        onConfirm={remove}
        onCancel={() => setIsConfirmingRemoval(false)}
        isWorking={isWorking}
      />
    </Card>
  )
}
