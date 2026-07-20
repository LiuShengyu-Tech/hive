import { useEffect, useRef, useState } from 'react'

import {
  type ChatActivityEntry,
  type ChatActivityEntryPayload,
  fromChatActivityPayload,
  listChatActivity,
  toChatActivitySocketUrl,
} from '../api.js'

const INITIAL_LOAD_LIMIT = 200
const MAX_ENTRIES = 500
const RECONNECT_BASE_MS = 500
const RECONNECT_MAX_MS = 8000
const RECONNECT_MAX_ATTEMPTS = 6
// Only ticks while the socket is down/reconnecting — the WS push is the
// normal-path low-latency channel; this is strictly a safety net so the
// feed doesn't go completely silent during an extended reconnect gap.
const FALLBACK_POLL_MS = 4000

// Dispatch and reply-stream entries can be re-emitted with a later state
// without a new `createdAt` — the merge cursor must use the visible-update
// time (`updatedAt`), not creation time, or later updates on an
// already-seen entry are silently dropped or (worse) allowed to regress.
const cursorTimeFor = (entry: ChatActivityEntry) =>
  entry.kind === 'dispatch' ||
  entry.kind === 'orchestrator_reply_stream' ||
  entry.kind === 'orchestrator_progress'
    ? entry.updatedAt
    : entry.createdAt

interface ActivityMessage {
  entries?: unknown
  type?: string
}

/**
 * Initial history over HTTP, then low-latency incremental updates over a
 * per-workspace WebSocket (`/ws/activity/:id`) — the same redacted
 * projection `GET /api/ui/workspaces/:id/activity` serves. Reconnects with
 * bounded exponential backoff and falls back to a slow safety poll only
 * while the socket is down. Every merge is id-keyed and cursor-guarded so a
 * stale/duplicate/out-of-order event can never regress an already-applied
 * dispatch or reply-stream state.
 */
export const useChatActivity = (workspaceId: string | null) => {
  const [entries, setEntries] = useState<ChatActivityEntry[]>([])
  const [error, setError] = useState<string | null>(null)
  const lastCursorRef = useRef(0)

  useEffect(() => {
    lastCursorRef.current = 0
    setEntries([])
    setError(null)

    if (!workspaceId) return

    let cancelled = false
    let socket: WebSocket | null = null
    let reconnectAttempt = 0
    let reconnectTimer: number | undefined
    let pollTimer: number | undefined
    let pollInFlight = false

    const mergeEntries = (fresh: ChatActivityEntry[]) => {
      if (fresh.length === 0) return
      const nextCursor = fresh.reduce(
        (max, entry) => Math.max(max, cursorTimeFor(entry)),
        lastCursorRef.current
      )
      lastCursorRef.current = nextCursor
      setEntries((current) => {
        const byId = new Map(current.map((entry) => [entry.id, entry]))
        for (const entry of fresh) {
          const existing = byId.get(entry.id)
          // Never let a stale/out-of-order re-delivery regress an entry
          // that has already moved further along (e.g. a re-fetched
          // "submitted" dispatch arriving after "reported" was applied).
          if (existing && cursorTimeFor(existing) > cursorTimeFor(entry)) continue
          byId.set(entry.id, entry)
        }
        const merged = Array.from(byId.values())
        merged.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
        return merged.slice(Math.max(0, merged.length - MAX_ENTRIES))
      })
    }

    const reportError = (err: unknown) => {
      if (cancelled) return
      setError(err instanceof Error ? err.message : String(err))
    }

    const loadSince = (sinceMs: number) => {
      const overlap = sinceMs > 0 ? Math.max(0, sinceMs - 1) : 0
      return listChatActivity(workspaceId, { sinceMs: overlap })
        .then((fresh) => {
          if (cancelled) return
          setError(null)
          mergeEntries(fresh)
        })
        .catch(reportError)
    }

    const pollOnce = () => {
      if (pollInFlight) return
      pollInFlight = true
      void loadSince(lastCursorRef.current).finally(() => {
        pollInFlight = false
      })
    }

    const stopPollFallback = () => {
      if (pollTimer !== undefined) window.clearInterval(pollTimer)
      pollTimer = undefined
    }

    const startPollFallback = () => {
      if (pollTimer !== undefined) return
      pollTimer = window.setInterval(pollOnce, FALLBACK_POLL_MS)
    }

    const scheduleReconnect = () => {
      if (cancelled) return
      // While down, keep the feed alive over the safety poll.
      startPollFallback()
      const attempt = Math.min(reconnectAttempt, RECONNECT_MAX_ATTEMPTS)
      reconnectAttempt += 1
      const delay = Math.min(RECONNECT_BASE_MS * 2 ** attempt, RECONNECT_MAX_MS)
      reconnectTimer = window.setTimeout(connect, delay)
    }

    const connect = () => {
      if (cancelled) return
      let nextSocket: WebSocket
      try {
        nextSocket = new WebSocket(toChatActivitySocketUrl(workspaceId))
      } catch (err) {
        reportError(err)
        scheduleReconnect()
        return
      }
      socket = nextSocket
      nextSocket.onopen = () => {
        if (cancelled) return
        reconnectAttempt = 0
        stopPollFallback()
        // Catch up on anything created between the last HTTP load/poll and
        // this connection opening — the socket only pushes NEW events.
        pollOnce()
      }
      nextSocket.onmessage = (event) => {
        if (cancelled) return
        let payload: ActivityMessage
        try {
          payload = JSON.parse(String(event.data)) as ActivityMessage
        } catch {
          return
        }
        if (payload.type !== 'activity-append' || !Array.isArray(payload.entries)) return
        mergeEntries((payload.entries as ChatActivityEntryPayload[]).map(fromChatActivityPayload))
      }
      nextSocket.onclose = () => {
        if (cancelled) return
        scheduleReconnect()
      }
      nextSocket.onerror = () => {
        nextSocket.close()
      }
    }

    pollInFlight = true
    void listChatActivity(workspaceId, { limit: INITIAL_LOAD_LIMIT })
      .then((fresh) => {
        if (cancelled) return
        setError(null)
        mergeEntries(fresh)
      })
      .catch(reportError)
      .finally(() => {
        pollInFlight = false
        connect()
      })

    return () => {
      cancelled = true
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer)
      stopPollFallback()
      socket?.close()
    }
  }, [workspaceId])

  return { entries, error }
}
