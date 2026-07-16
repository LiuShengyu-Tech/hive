/**
 * Member activity classifier. Public agent status stays idle/working/stopped
 * (spec §3.6) — this is a second, additive observation layer surfaced only on
 * team-list payloads for UI/diagnostics. Pure function, no I/O: callers
 * gather signals from the in-memory tracker, SQLite messages, and the live
 * run registry, then hand them here.
 */
export type ActivityState = 'active' | 'waiting' | 'quiet' | 'possibly_stalled' | 'offline'

export type ActivitySignalKind =
  | 'pty_output'
  | 'stdin_write'
  | 'team_status'
  | 'team_report'
  | 'run_started'

export type ActivityReasonCode =
  | 'pty_not_running'
  | 'no_pending_task'
  | 'recent_output'
  | 'recent_status_report'
  | 'recent_stdin_write'
  | 'recent_run_start'
  | 'quiet_since_last_activity'
  | 'possibly_stalled_since_last_activity'

export interface ActivitySignal {
  atMs: number
  kind: ActivitySignalKind
}

export interface ClassifyAgentActivityInput {
  hasLiveRun: boolean
  nowMs: number
  pendingTaskCount: number
  /** All known signals for this agent, any order, any subset. */
  signals: ActivitySignal[]
}

export interface AgentActivityClassification {
  lastActivityAt: number | null
  lastActivityKind: ActivitySignalKind | null
  reasonCode: ActivityReasonCode
  state: ActivityState
}

// Kinds that count as direct evidence the agent itself just did something.
const ACTIVE_SIGNAL_KINDS = new Set<ActivitySignalKind>([
  'pty_output',
  'team_status',
  'team_report',
])
// Kinds that only prove the server nudged the agent (or it just started) —
// not that the agent has responded yet, so this stays "waiting", not "active".
const WAITING_SIGNAL_KINDS = new Set<ActivitySignalKind>(['stdin_write', 'run_started'])

export const ACTIVE_WINDOW_MS = 30_000
export const WAITING_WINDOW_MS = 2 * 60_000
export const QUIET_WINDOW_MS = 10 * 60_000

const latestOf = (signals: ActivitySignal[]): ActivitySignal | null =>
  signals.reduce<ActivitySignal | null>(
    (latest, signal) => (!latest || signal.atMs > latest.atMs ? signal : latest),
    null
  )

export const classifyAgentActivity = ({
  hasLiveRun,
  nowMs,
  pendingTaskCount,
  signals,
}: ClassifyAgentActivityInput): AgentActivityClassification => {
  const overallLatest = latestOf(signals)
  const lastActivityAt = overallLatest?.atMs ?? null
  const lastActivityKind = overallLatest?.kind ?? null

  if (!hasLiveRun) {
    return { lastActivityAt, lastActivityKind, reasonCode: 'pty_not_running', state: 'offline' }
  }

  // No pending dispatch: the agent has nothing to be judged against, so it is
  // never "stalled" here regardless of how long it has been silent.
  if (pendingTaskCount === 0) {
    return { lastActivityAt, lastActivityKind, reasonCode: 'no_pending_task', state: 'waiting' }
  }

  // Classify from the latest event, not merely any recent event. A fresh
  // stdin_write/run_started must supersede output or status from the previous
  // task; the agent becomes active again only after it produces a newer
  // output/status/report signal.
  if (
    overallLatest &&
    ACTIVE_SIGNAL_KINDS.has(overallLatest.kind) &&
    nowMs - overallLatest.atMs <= ACTIVE_WINDOW_MS
  ) {
    return {
      lastActivityAt,
      lastActivityKind,
      reasonCode: overallLatest.kind === 'pty_output' ? 'recent_output' : 'recent_status_report',
      state: 'active',
    }
  }

  if (
    overallLatest &&
    WAITING_SIGNAL_KINDS.has(overallLatest.kind) &&
    nowMs - overallLatest.atMs <= WAITING_WINDOW_MS
  ) {
    return {
      lastActivityAt,
      lastActivityKind,
      reasonCode: overallLatest.kind === 'run_started' ? 'recent_run_start' : 'recent_stdin_write',
      state: 'waiting',
    }
  }

  // A live run always carries a synthesized `run_started` signal (see
  // agent-activity-resolver.ts), so overallLatest is non-null whenever
  // hasLiveRun is true in practice. The null branch stays conservative
  // ("quiet", not "possibly_stalled") in case a caller omits it.
  if (!overallLatest || nowMs - overallLatest.atMs <= QUIET_WINDOW_MS) {
    return {
      lastActivityAt,
      lastActivityKind,
      reasonCode: 'quiet_since_last_activity',
      state: 'quiet',
    }
  }

  return {
    lastActivityAt,
    lastActivityKind,
    reasonCode: 'possibly_stalled_since_last_activity',
    state: 'possibly_stalled',
  }
}
