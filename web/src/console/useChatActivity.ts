import { useEffect, useRef, useState } from 'react'

import { type ChatActivityEntry, listChatActivity } from '../api.js'

const POLL_INTERVAL_MS = 1500
const MAX_POLL_INTERVAL_MS = 8000
const MAX_ENTRIES = 500
const INITIAL_LOAD_LIMIT = 200

const getPollDelay = (failureCount: number) =>
  Math.min(POLL_INTERVAL_MS * 2 ** failureCount, MAX_POLL_INTERVAL_MS)

// Dispatch entries can be re-emitted with a later state (submitted -> reported
// / cancelled) without a new `createdAt` — the cursor must advance on the
// dispatch's visible-update time (`updatedAt`), not its creation time, or
// later state changes on an already-seen dispatch are silently dropped.
const cursorTimeFor = (entry: ChatActivityEntry) =>
  entry.kind === 'dispatch' ? entry.updatedAt : entry.createdAt

/**
 * Lightweight polling instead of a websocket: chat/activity volume is low
 * (human messages plus dispatch lifecycle events), so a bounded poll loop
 * gives near-real-time updates without new WS server infrastructure.
 */
export const useChatActivity = (workspaceId: string | null) => {
  const [entries, setEntries] = useState<ChatActivityEntry[]>([])
  const [error, setError] = useState<string | null>(null)
  const lastCreatedAtRef = useRef(0)

  useEffect(() => {
    lastCreatedAtRef.current = 0
    setEntries([])
    setError(null)

    if (!workspaceId) return

    let cancelled = false
    let inFlight = false
    let failureCount = 0
    let timeout: number | undefined

    const scheduleNext = () => {
      if (!cancelled) timeout = window.setTimeout(load, getPollDelay(failureCount))
    }

    const load = () => {
      if (inFlight) return
      inFlight = true
      const cursor = lastCreatedAtRef.current
      // 1ms overlap so an entry landing on the same millisecond as the cursor
      // is never skipped; `since > 0` below still gates "is this a poll" so
      // the overlap can't push us back into initial-load `limit` mode.
      const since = cursor > 0 ? Math.max(0, cursor - 1) : 0
      void listChatActivity(
        workspaceId,
        cursor > 0 ? { sinceMs: since } : { limit: INITIAL_LOAD_LIMIT }
      )
        .then((fresh) => {
          if (cancelled) return
          failureCount = 0
          setError(null)
          if (fresh.length === 0) return
          const nextCursor = fresh.reduce(
            (max, entry) => Math.max(max, cursorTimeFor(entry)),
            lastCreatedAtRef.current
          )
          lastCreatedAtRef.current = nextCursor
          setEntries((current) => {
            const merged = cursor > 0 ? [...current, ...fresh] : fresh
            // Map dedup keeps the last occurrence per id, so a re-emitted
            // dispatch (same id, later state) replaces the stale entry.
            const deduped = Array.from(new Map(merged.map((entry) => [entry.id, entry])).values())
            deduped.sort((a, b) => a.createdAt - b.createdAt)
            return deduped.slice(Math.max(0, deduped.length - MAX_ENTRIES))
          })
        })
        .catch((err) => {
          if (cancelled) return
          failureCount = Math.min(failureCount + 1, 4)
          setError(err instanceof Error ? err.message : String(err))
        })
        .finally(() => {
          inFlight = false
          scheduleNext()
        })
    }

    load()
    return () => {
      cancelled = true
      if (timeout !== undefined) window.clearTimeout(timeout)
    }
  }, [workspaceId])

  return { entries, error }
}
