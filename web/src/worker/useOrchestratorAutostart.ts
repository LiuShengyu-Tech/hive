import { useEffect, useRef } from 'react'
import type { OrchestratorPaneState } from './OrchestratorPane.js'

interface UseOrchestratorAutostartInput {
  onStart: () => void
  state: OrchestratorPaneState
  workspaceId: string | undefined
}

/**
 * Auto-starts the Orchestrator once per workspace when the user opens its
 * central Chat and finds it stopped — the CMD terminal modal used to be the
 * only way to trigger a start. Guarded by a per-workspace "already
 * attempted" set (not component state) so React StrictMode's double-invoke,
 * unrelated re-renders, and a failed start can never turn this into a retry
 * loop: `state.kind` only reads `'stopped'` again after a fresh workspace
 * switch, an explicit manual stop, or a manual retry — never on its own.
 */
export const useOrchestratorAutostart = ({
  onStart,
  state,
  workspaceId,
}: UseOrchestratorAutostartInput) => {
  const attemptedRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (!workspaceId) return
    if (attemptedRef.current.has(workspaceId)) return
    if (state.kind !== 'stopped') return
    attemptedRef.current.add(workspaceId)
    onStart()
  }, [onStart, state.kind, workspaceId])
}
