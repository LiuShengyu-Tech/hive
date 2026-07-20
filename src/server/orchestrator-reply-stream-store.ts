import { randomUUID } from 'node:crypto'

import type { Database } from 'better-sqlite3'

export type ReplyStreamStatus = 'streaming' | 'complete'

export interface ReplyStreamRecord {
  createdAt: number
  fromAgentId: string
  id: string
  status: ReplyStreamStatus
  text: string
  updatedAt: number
  workspaceId: string
}

interface ReplyStreamRow {
  created_at: number
  from_agent_id: string
  id: string
  status: ReplyStreamStatus
  text: string
  updated_at: number
  workspace_id: string
}

const fromRow = (row: ReplyStreamRow): ReplyStreamRecord => ({
  createdAt: row.created_at,
  fromAgentId: row.from_agent_id,
  id: row.id,
  status: row.status,
  text: row.text,
  updatedAt: row.updated_at,
  workspaceId: row.workspace_id,
})

/**
 * Small, session-scoped table for the optional segmented Orchestrator-reply
 * lifecycle (`team reply --start/--append/--complete`). Each call is one
 * SQLite write of one chunk — this is meant for a handful of natural
 * sentence/paragraph-sized segments per reply, not a per-token/per-character
 * write amplification path.
 */
export const createOrchestratorReplyStreamStore = (db: Database) => {
  const startStream = (
    workspaceId: string,
    fromAgentId: string,
    initialText: string
  ): ReplyStreamRecord => {
    const now = Date.now()
    const record: ReplyStreamRecord = {
      createdAt: now,
      fromAgentId,
      id: randomUUID(),
      status: 'streaming',
      text: initialText,
      updatedAt: now,
      workspaceId,
    }
    db.prepare(
      `INSERT INTO orchestrator_reply_streams
         (id, workspace_id, from_agent_id, status, text, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      record.id,
      record.workspaceId,
      record.fromAgentId,
      record.status,
      record.text,
      record.createdAt,
      record.updatedAt
    )
    return record
  }

  const getStream = (id: string, workspaceId: string): ReplyStreamRecord | null => {
    const row = db
      .prepare('SELECT * FROM orchestrator_reply_streams WHERE id = ? AND workspace_id = ?')
      .get(id, workspaceId) as ReplyStreamRow | undefined
    return row ? fromRow(row) : null
  }

  const appendToStream = (
    id: string,
    workspaceId: string,
    chunk: string
  ): ReplyStreamRecord | null => {
    const existing = getStream(id, workspaceId)
    if (!existing || existing.status !== 'streaming') return null
    const now = Date.now()
    const text = existing.text + chunk
    db.prepare(
      `UPDATE orchestrator_reply_streams SET text = ?, updated_at = ?
       WHERE id = ? AND workspace_id = ?`
    ).run(text, now, id, workspaceId)
    return { ...existing, text, updatedAt: now }
  }

  const completeStream = (
    id: string,
    workspaceId: string,
    finalChunk: string
  ): ReplyStreamRecord | null => {
    const existing = getStream(id, workspaceId)
    if (!existing || existing.status !== 'streaming') return null
    const now = Date.now()
    const text = existing.text + finalChunk
    db.prepare(
      `UPDATE orchestrator_reply_streams SET text = ?, status = 'complete', updated_at = ?
       WHERE id = ? AND workspace_id = ?`
    ).run(text, now, id, workspaceId)
    return { ...existing, status: 'complete', text, updatedAt: now }
  }

  const listActiveOrRecent = (workspaceId: string, sinceMs: number): ReplyStreamRecord[] => {
    const rows = db
      .prepare(
        `SELECT * FROM orchestrator_reply_streams
         WHERE workspace_id = ? AND updated_at >= ?
         ORDER BY created_at ASC`
      )
      .all(workspaceId, sinceMs) as ReplyStreamRow[]
    return rows.map(fromRow)
  }

  return { appendToStream, completeStream, getStream, listActiveOrRecent, startStream }
}

export type OrchestratorReplyStreamStore = ReturnType<typeof createOrchestratorReplyStreamStore>
