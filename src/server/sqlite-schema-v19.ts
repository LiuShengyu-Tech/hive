import type { Database } from 'better-sqlite3'

// Segmented Orchestrator reply streams. Kept in its own table (not the
// `messages` table's existing `orchestrator_reply` rows) so the one-shot
// `team reply` path stays byte-for-byte unchanged: a stream's accumulated
// text lives here until `complete`, at which point the chat-activity read
// model just serves this row directly — no need to also duplicate it into
// `messages`, and no risk of touching the already-shipped orchestrator_reply
// recovery/redaction code paths in message-log-store.ts.
export const applySchemaVersion19 = (db: Database) => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS orchestrator_reply_streams (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      from_agent_id TEXT NOT NULL,
      status TEXT NOT NULL,
      text TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_orchestrator_reply_streams_workspace
      ON orchestrator_reply_streams (workspace_id, updated_at);
  `)
}
