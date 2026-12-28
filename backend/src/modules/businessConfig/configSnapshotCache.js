// In-process LRU cache of configuration snapshots, keyed by config_version_id (#40).
// A version never changes after it is written, so a cached entry is never stale and no instance ever
// needs to be told that another instance changed something: a new save makes a new id, which is a miss.
const DEFAULT_MAXIMUM_ENTRIES = 500

export function createConfigSnapshotCache({ maximumEntries = DEFAULT_MAXIMUM_ENTRIES } = {}) {
  // A Map keeps insertion order, so the first key is the least recently used.
  const entriesByVersionId = new Map()

  return {
    get(configVersionId) {
      const entry = entriesByVersionId.get(configVersionId)
      if (entry === undefined) {
        return undefined
      }
      entriesByVersionId.delete(configVersionId)
      entriesByVersionId.set(configVersionId, entry)
      return entry
    },
    set(configVersionId, entry) {
      entriesByVersionId.delete(configVersionId)
      entriesByVersionId.set(configVersionId, entry)
      if (entriesByVersionId.size > maximumEntries) {
        entriesByVersionId.delete(entriesByVersionId.keys().next().value)
      }
    },
    clear() {
      entriesByVersionId.clear()
    },
    get size() {
      return entriesByVersionId.size
    },
  }
}

export const configSnapshotCache = createConfigSnapshotCache()
