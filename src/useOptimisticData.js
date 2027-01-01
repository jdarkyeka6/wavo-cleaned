import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { applyChange, applyChanges, createQueue } from './lib/optimistic.js'

/**
 * Data from the server, with the taps that are still being saved on top.
 * `commit` shows a change at once, saves it, and takes it back if that fails.
 * `age` goes up with every save, so a refresh can tell that it read too early.
 */
export function useOptimisticData(initial, userId) {
  const [saved, setSaved] = useState(initial)
  const [changes, setChanges] = useState([])
  const [queue] = useState(createQueue)
  const view = useMemo(() => applyChanges(saved, changes, userId), [saved, changes, userId])
  const current = useRef(view)
  const age = useRef(0)
  const count = useRef(0)
  const user = useRef(userId)
  useLayoutEffect(() => {
    current.current = view
    user.current = userId
  })

  const commit = useCallback(async (change, save) => {
    count.current += 1
    const entry = { ...change, entry: count.current }
    setChanges((list) => [...list, entry])
    // Two taps within one frame must already see each other.
    current.current = applyChange(current.current, entry, user.current)
    try {
      const result = await queue.run(`${change.type}:${change.id || ''}`, save)
      setSaved((data) => applyChange(data, entry, user.current))
      return result
    } finally {
      age.current += 1
      setChanges((list) => list.filter((item) => item !== entry))
    }
  }, [queue])

  return { view, setSaved, commit, current, age, queue }
}
