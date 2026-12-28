import { useCallback, useEffect, useState } from 'react'
import { getCustomer } from '../api/customersApi.js'

// One customer (#231). reload asks again after a change. The page keys itself by customer id.
export function useCustomer(customerId) {
  const [state, setState] = useState({ customer: null, isLoading: true, errorMessage: '' })
  const [reloadCount, setReloadCount] = useState(0)

  useEffect(() => {
    let isCancelled = false
    getCustomer(customerId)
      .then((response) => !isCancelled && setState({ customer: response.customer, isLoading: false, errorMessage: '' }))
      .catch((error) => !isCancelled && setState((current) => ({ ...current, isLoading: false, errorMessage: error.message })))
    return () => {
      isCancelled = true
    }
  }, [customerId, reloadCount])

  const reload = useCallback(() => setReloadCount((count) => count + 1), [])
  return { ...state, reload }
}
