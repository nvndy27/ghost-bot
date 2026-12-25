import { useCallback, useState } from 'react'

/** What is typed for a group and not sent yet. Kept while the app is open, so looking at another chat loses nothing. */
const kept = new Map<string, unknown>()

/** Select the exact discussion before opening its group from another chat. */
export function prepareDiscussionOpen(teamId: string, discussionId: string | null) {
  kept.set('discussion:'+teamId,discussionId)
}

/** Like useState, for a value that outlives the view; a change made after the view closed is kept too. */
export function useKept<T>(key: string, initial: T): [T, (next: T | ((current: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => kept.has(key) ? kept.get(key) as T : initial)
  const set = useCallback((next: T | ((current: T) => T)) => {
    const current = kept.has(key) ? kept.get(key) as T : initial
    const result = typeof next === 'function' ? (next as (current: T) => T)(current) : next
    kept.set(key, result)
    setValue(result)
  }, [key])
  return [value, set]
}
