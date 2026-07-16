import type { Database } from 'better-sqlite3'

/**
 * Redacted activity feed for the chat console. `text` is only ever populated
 * for `user_input` rows: agent-to-agent send/report/status/cancel bodies stay
 * out of this read model entirely, at the SQL layer, so no serializer bug can
 * leak them to the UI.
 */
export type ChatActivityKind = 'user_input' | 'agent_status' | 'dispatch'

export type ChatActivityDispatchState = 'queued' | 'submitted' | 'reported' | 'cancelled'

export interface ChatActivityRecord {
  createdAt: number
  fromAgentId: string | null
  id: string
  kind: ChatActivityKind
  state: ChatActivityDispatchState | null
  text: string | null
  toAgentId: string | null
  updatedAt: number
}

export interface ListChatActivityOptions {
  limit?: number
  sinceMs?: number
}

interface ChatMessageRow {
  created_at: number
  from_agent_id: string | null
  sequence: number
  text: string | null
  to_agent_id: string | null
  type: 'user_input' | 'status'
  worker_id: string
}

interface ChatDispatchRow {
  created_at: number
  delivered_at: number | null
  from_agent_id: string | null
  id: string
  reported_at: number | null
  status: ChatActivityDispatchState
  submitted_at: number | null
  to_agent_id: string
}

const DEFAULT_LIMIT = 200

export const createChatActivityStore = (db: Database) => {
  const listChatMessages = (workspaceId: string, sinceMs: number): ChatActivityRecord[] => {
    const rows = db
      .prepare(
        `SELECT sequence, worker_id, from_agent_id, to_agent_id, created_at, type,
                CASE WHEN type = 'user_input' THEN text ELSE NULL END AS text
         FROM messages
         WHERE workspace_id = ?
           AND type IN ('user_input', 'status')
           AND created_at >= ?
         ORDER BY sequence ASC`
      )
      .all(workspaceId, sinceMs) as ChatMessageRow[]

    return rows.map((row) => ({
      createdAt: row.created_at,
      fromAgentId: row.type === 'user_input' ? null : (row.from_agent_id ?? row.worker_id),
      id: `msg:${row.sequence}`,
      kind: row.type === 'user_input' ? 'user_input' : 'agent_status',
      state: null,
      text: row.type === 'user_input' ? (row.text ?? '') : null,
      toAgentId: row.type === 'user_input' ? row.worker_id : null,
      updatedAt: row.created_at,
    }))
  }

  const listChatDispatches = (workspaceId: string, sinceMs: number): ChatActivityRecord[] => {
    const rows = db
      .prepare(
        `SELECT id, from_agent_id, to_agent_id, status, created_at, delivered_at, submitted_at, reported_at
         FROM dispatches
         WHERE workspace_id = ?
           AND MAX(
             created_at,
             COALESCE(delivered_at, 0),
             COALESCE(submitted_at, 0),
             COALESCE(reported_at, 0)
           ) >= ?
         ORDER BY sequence ASC`
      )
      .all(workspaceId, sinceMs) as ChatDispatchRow[]

    return rows.map((row) => ({
      createdAt: row.created_at,
      fromAgentId: row.from_agent_id,
      id: `dispatch:${row.id}`,
      kind: 'dispatch',
      state: row.status,
      text: null,
      toAgentId: row.to_agent_id,
      updatedAt: Math.max(
        row.created_at,
        row.delivered_at ?? 0,
        row.submitted_at ?? 0,
        row.reported_at ?? 0
      ),
    }))
  }

  const listActivity = (
    workspaceId: string,
    options: ListChatActivityOptions = {}
  ): ChatActivityRecord[] => {
    const limit = options.limit ?? DEFAULT_LIMIT
    const sinceMs = options.sinceMs ?? 0
    const merged = [
      ...listChatMessages(workspaceId, sinceMs),
      ...listChatDispatches(workspaceId, sinceMs),
    ].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))

    if (options.sinceMs !== undefined) {
      return merged.slice(0, limit)
    }
    return merged.slice(Math.max(0, merged.length - limit))
  }

  return { listActivity }
}

export type ChatActivityStore = ReturnType<typeof createChatActivityStore>
