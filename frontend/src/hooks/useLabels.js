import { useCallback, useEffect, useState } from 'react'
import { createLabel, listLabels } from '../api/labelsApi.js'

// The labels of the business, for the label picker and the labels page (#229). createNewLabel adds one in place;
// reload asks again after a change.
export function useLabels() {
  const [state, setState] = useState({ labels: [], isLoading: true, errorMessage: '' })
  const [reloadCount, setReloadCount] = useState(0)

  useEffect(() => {
    let isCancelled = false
    listLabels()
      .then((response) => !isCancelled && setState({ labels: response.labels, isLoading: false, errorMessage: '' }))
      .catch((error) => !isCancelled && setState((current) => ({ ...current, isLoading: false, errorMessage: error.message })))
    return () => {
      isCancelled = true
    }
  }, [reloadCount])

  const reload = useCallback(() => setReloadCount((count) => count + 1), [])

  const createNewLabel = useCallback(async ({ name, colorHex }) => {
    const { label } = await createLabel({ name, colorHex })
    setState((current) => ({
      ...current,
      labels: [...current.labels, label].sort((firstLabel, secondLabel) => firstLabel.name.localeCompare(secondLabel.name)),
    }))
    return label
  }, [])

  return { ...state, reload, createNewLabel }
}
