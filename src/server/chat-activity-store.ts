import type { Database } from 'better-sqlite3'

/**
 * Redacted activity feed for the chat console. `text` is only ever populated
 * for `user_input`, `orchestrator_reply`, `orchestrator_reply_stream`, and
 * `orchestrator_progress` rows: agent-to-agent send/report/status/cancel
 * bodies stay out of this read model entirely, at the SQL layer, so no
 * serializer bug can leak them to the UI. `orchestrator_reply` rows are only
 * ever written by the authenticated workspace Orchestrator (enforced in
 * `team-authz.ts` / `routes-team.ts` before the SQLite insert), so surfacing
 * their text here does not require re-checking the writer's identity at read
 * time. `orchestrator_reply_stream` rows (segmented replies,
 * `orchestrator_reply_streams` table) and `orchestrator_progress` rows
 * (public coordination-progress labels, `orchestrator_progress_events`
 * table) carry the same guarantee for the same reason — both are
 * Orchestrator-only writes, enforced the same way. `orchestrator_progress`
 * text is always a short public label the Orchestrator chose to publish,
 * never hidden reasoning or worker report/status text.
 */
export type ChatActivityKind =
  | 'user_input'
  | 'orchestrator_reply'
  | 'orchestrator_reply_stream'
  | 'orchestrator_progress'
  | 'agent_status'
  | 'dispatch'

export type ChatActivityDispatchState = 'queued' | 'submitted' | 'reported' | 'cancelled'
export type ChatActivityReplyStreamState = 'streaming' | 'complete'
export type ChatActivityState = ChatActivityDispatchState | ChatActivityReplyStreamState

export interface ChatActivityRecord {
  createdAt: number
  fromAgentId: string | null
  id: string
  kind: ChatActivityKind
  state: ChatActivityState | null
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
  type: 'user_input' | 'orchestrator_reply' | 'status'
  worker_id: string
}

interface ChatReplyStreamRow {
  created_at: number
  from_agent_id: string
  id: string
  status: ChatActivityReplyStreamState
  text: string
  updated_at: number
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

interface ChatProgressRow {
  created_at: number
  from_agent_id: string
  id: string
  label: string
}

const DEFAULT_LIMIT = 200

export const createChatActivityStore = (db: Database) => {
  const listChatMessages = (workspaceId: string, sinceMs: number): ChatActivityRecord[] => {
    const rows = db
      .prepare(
        `SELECT sequence, worker_id, from_agent_id, to_agent_id, created_at, type,
                CASE WHEN type IN ('user_input', 'orchestrator_reply') THEN text ELSE NULL END AS text
         FROM messages
         WHERE workspace_id = ?
           AND type IN ('user_input', 'orchestrator_reply', 'status')
           AND created_at >= ?
         ORDER BY sequence ASC`
      )
      .all(workspaceId, sinceMs) as ChatMessageRow[]

    return rows.map((row) => ({
      createdAt: row.created_at,
      fromAgentId: row.type === 'user_input' ? null : (row.from_agent_id ?? row.worker_id),
      id: `msg:${row.sequence}`,
      kind:
        row.type === 'user_input'
          ? 'user_input'
          : row.type === 'orchestrator_reply'
            ? 'orchestrator_reply'
            : 'agent_status',
      state: null,
      text:
        row.type === 'user_input' || row.type === 'orchestrator_reply' ? (row.text ?? '') : null,
      toAgentId: row.type === 'user_input' ? row.worker_id : null,
      updatedAt: row.created_at,
    }))
  }

  const listChatReplyStreams = (workspaceId: string, sinceMs: number): ChatActivityRecord[] => {
    const rows = db
      .prepare(
        `SELECT id, from_agent_id, status, text, created_at, updated_at
         FROM orchestrator_reply_streams
         WHERE workspace_id = ? AND updated_at >= ?
         ORDER BY created_at ASC`
      )
      .all(workspaceId, sinceMs) as ChatReplyStreamRow[]

    return rows.map((row) => ({
      createdAt: row.created_at,
      fromAgentId: row.from_agent_id,
      id: `reply-stream:${row.id}`,
      kind: 'orchestrator_reply_stream',
      state: row.status,
      text: row.text,
      toAgentId: null,
      updatedAt: row.updated_at,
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

  const listChatProgress = (workspaceId: string, sinceMs: number): ChatActivityRecord[] => {
    const rows = db
      .prepare(
        `SELECT id, from_agent_id, label, created_at
         FROM orchestrator_progress_events
         WHERE workspace_id = ? AND created_at >= ?
         ORDER BY created_at ASC`
      )
      .all(workspaceId, sinceMs) as ChatProgressRow[]

    return rows.map((row) => ({
      createdAt: row.created_at,
      fromAgentId: row.from_agent_id,
      id: `progress:${row.id}`,
      kind: 'orchestrator_progress',
      state: null,
      text: row.label,
      toAgentId: null,
      updatedAt: row.created_at,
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
      ...listChatReplyStreams(workspaceId, sinceMs),
      ...listChatDispatches(workspaceId, sinceMs),
      ...listChatProgress(workspaceId, sinceMs),
    ].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))

    if (options.sinceMs !== undefined) {
      return merged.slice(0, limit)
    }
    return merged.slice(Math.max(0, merged.length - limit))
  }

  return { listActivity }
}

export type ChatActivityStore = ReturnType<typeof createChatActivityStore>
