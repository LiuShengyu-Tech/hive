import type { ActivitySignal, ActivitySignalKind } from './agent-activity-classifier.js'
import type { PtyOutputBus } from './pty-output-bus.js'

interface TrackedOutput {
  runId: string
  unsubscribe: () => void
}

const trackerKey = (workspaceId: string, agentId: string) => `${workspaceId}:${agentId}`

/**
 * In-memory only — per AGENTS.md, no per-PTY-chunk SQLite writes. Tracks the
 * most recent `pty_output` / `stdin_write` signal per agent. Reset on process
 * restart; restart-safe activity (team status/report) is read from SQLite by
 * the caller instead, so a fresh tracker never fabricates false "quiet".
 */
export const createAgentActivityTracker = (outputBus: PtyOutputBus | undefined) => {
  const outputs = new Map<string, TrackedOutput>()
  const lastSignal = new Map<string, ActivitySignal>()

  const recordSignal = (
    workspaceId: string,
    agentId: string,
    kind: ActivitySignalKind,
    atMs: number
  ) => {
    const key = trackerKey(workspaceId, agentId)
    const existing = lastSignal.get(key)
    if (existing && existing.atMs > atMs) return
    lastSignal.set(key, { atMs, kind })
  }

  return {
    attachOutput(workspaceId: string, agentId: string, runId: string) {
      if (!outputBus) return
      const key = trackerKey(workspaceId, agentId)
      const existing = outputs.get(key)
      if (existing) {
        if (existing.runId === runId) return
        existing.unsubscribe()
      }
      const unsubscribe = outputBus.subscribe(runId, () => {
        recordSignal(workspaceId, agentId, 'pty_output', Date.now())
      })
      outputs.set(key, { runId, unsubscribe })
    },
    detachOutput(workspaceId: string, agentId: string) {
      const key = trackerKey(workspaceId, agentId)
      const entry = outputs.get(key)
      if (!entry) return
      entry.unsubscribe()
      outputs.delete(key)
    },
    recordStdinWrite(workspaceId: string, agentId: string, atMs: number = Date.now()) {
      recordSignal(workspaceId, agentId, 'stdin_write', atMs)
    },
    getLastSignal(workspaceId: string, agentId: string): ActivitySignal | null {
      return lastSignal.get(trackerKey(workspaceId, agentId)) ?? null
    },
    clear(workspaceId: string, agentId: string) {
      const key = trackerKey(workspaceId, agentId)
      lastSignal.delete(key)
      const entry = outputs.get(key)
      if (entry) {
        entry.unsubscribe()
        outputs.delete(key)
      }
    },
    closeAll() {
      for (const entry of outputs.values()) entry.unsubscribe()
      outputs.clear()
      lastSignal.clear()
    },
  }
}

export type AgentActivityTracker = ReturnType<typeof createAgentActivityTracker>
