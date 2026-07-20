import type { ChatActivityEntry } from '../api.js'

export type CoordinatingStatus = 'coordinating' | 'awaiting-reply' | null

/**
 * Derives an honest "is something in flight" label purely from already-safe,
 * already-visible activity entries (dispatch lifecycle state + message
 * timestamps) — never from PTY output, reasoning, or any hidden signal. No
 * network calls, no guessing: if there's an open dispatch, or the latest
 * exchange is a user message with no reply yet, say so; otherwise say nothing.
 */
export const deriveCoordinatingStatus = (entries: ChatActivityEntry[]): CoordinatingStatus => {
  const hasOpenDispatch = entries.some(
    (entry) =>
      entry.kind === 'dispatch' && (entry.state === 'queued' || entry.state === 'submitted')
  )
  if (hasOpenDispatch) return 'coordinating'

  let lastUserAt = -1
  let lastReplyAt = -1
  for (const entry of entries) {
    if (entry.kind === 'user_input') lastUserAt = Math.max(lastUserAt, entry.createdAt)
    if (entry.kind === 'orchestrator_reply') lastReplyAt = Math.max(lastReplyAt, entry.createdAt)
  }
  if (lastUserAt > lastReplyAt) return 'awaiting-reply'

  return null
}
