import { randomUUID } from 'node:crypto'

import type { Database } from 'better-sqlite3'

export interface ProgressRecord {
  createdAt: number
  fromAgentId: string
  id: string
  label: string
  workspaceId: string
}

interface ProgressRow {
  created_at: number
  from_agent_id: string
  id: string
  label: string
  workspace_id: string
}

const fromRow = (row: ProgressRow): ProgressRecord => ({
  createdAt: row.created_at,
  fromAgentId: row.from_agent_id,
  id: row.id,
  label: row.label,
  workspaceId: row.workspace_id,
})

/**
 * Public Orchestrator coordination-progress events (`team progress`). Each
 * call is one immutable SQLite row — a short public label the Orchestrator
 * chose to publish on a real state change (analyzing, dispatched, waiting,
 * summarizing, ...), never hidden reasoning, tool params, or worker
 * report/status text. Written before any WS push, so a client that
 * reconnects (or the server restarts) can always recover full history via
 * `listRecent`.
 */
export const createOrchestratorProgressStore = (db: Database) => {
  const publishProgress = (
    workspaceId: string,
    fromAgentId: string,
    label: string
  ): ProgressRecord => {
    const record: ProgressRecord = {
      createdAt: Date.now(),
      fromAgentId,
      id: randomUUID(),
      label,
      workspaceId,
    }
    db.prepare(
      `INSERT INTO orchestrator_progress_events
         (id, workspace_id, from_agent_id, label, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(record.id, record.workspaceId, record.fromAgentId, record.label, record.createdAt)
    return record
  }

  const listRecent = (workspaceId: string, sinceMs: number): ProgressRecord[] => {
    const rows = db
      .prepare(
        `SELECT * FROM orchestrator_progress_events
         WHERE workspace_id = ? AND created_at >= ?
         ORDER BY created_at ASC`
      )
      .all(workspaceId, sinceMs) as ProgressRow[]
    return rows.map(fromRow)
  }

  return { listRecent, publishProgress }
}

export type OrchestratorProgressStore = ReturnType<typeof createOrchestratorProgressStore>
