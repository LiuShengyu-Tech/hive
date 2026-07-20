import type { Database } from 'better-sqlite3'

// Public Orchestrator coordination-progress events (`team progress`). Kept in
// its own table — never the `messages` table `message-log-store.ts` owns —
// so this stays a strictly additive, security-scoped read model: rows here
// are always a short Orchestrator-authored public label, never internal
// status/report/dispatch text, and never touch idle/working/stopped/pending
// state. See `orchestrator-progress-store.ts`.
export const applySchemaVersion20 = (db: Database) => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS orchestrator_progress_events (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      from_agent_id TEXT NOT NULL,
      label TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_orchestrator_progress_events_workspace
      ON orchestrator_progress_events (workspace_id, created_at);
  `)
}
