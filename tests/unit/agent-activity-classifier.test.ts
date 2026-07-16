import { describe, expect, test } from 'vitest'

import {
  ACTIVE_WINDOW_MS,
  type ActivitySignal,
  classifyAgentActivity,
  QUIET_WINDOW_MS,
  WAITING_WINDOW_MS,
} from '../../src/server/agent-activity-classifier.js'

const NOW = 1_000_000_000

const signal = (kind: ActivitySignal['kind'], ageMs: number): ActivitySignal => ({
  atMs: NOW - ageMs,
  kind,
})

describe('classifyAgentActivity', () => {
  test('PTY not running always classifies as offline, regardless of pending count or signals', () => {
    const result = classifyAgentActivity({
      hasLiveRun: false,
      nowMs: NOW,
      pendingTaskCount: 3,
      signals: [signal('pty_output', 0)],
    })
    expect(result).toEqual({
      lastActivityAt: NOW,
      lastActivityKind: 'pty_output',
      reasonCode: 'pty_not_running',
      state: 'offline',
    })
  })

  test('offline surfaces the last known signal even though the run is not live', () => {
    const result = classifyAgentActivity({
      hasLiveRun: false,
      nowMs: NOW,
      pendingTaskCount: 0,
      signals: [],
    })
    expect(result.lastActivityAt).toBeNull()
    expect(result.lastActivityKind).toBeNull()
    expect(result.state).toBe('offline')
  })

  test('no pending task is always waiting, never possibly_stalled, no matter how old the last signal is', () => {
    const result = classifyAgentActivity({
      hasLiveRun: true,
      nowMs: NOW,
      pendingTaskCount: 0,
      signals: [signal('pty_output', 24 * 60 * 60 * 1000)],
    })
    expect(result.state).toBe('waiting')
    expect(result.reasonCode).toBe('no_pending_task')
  })

  test('no pending task and no signal at all is still waiting', () => {
    const result = classifyAgentActivity({
      hasLiveRun: true,
      nowMs: NOW,
      pendingTaskCount: 0,
      signals: [],
    })
    expect(result.state).toBe('waiting')
    expect(result.reasonCode).toBe('no_pending_task')
  })

  describe('with a pending task and a live run', () => {
    test('pty_output within the active window is active', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('pty_output', ACTIVE_WINDOW_MS - 1)],
      })
      expect(result.state).toBe('active')
      expect(result.reasonCode).toBe('recent_output')
    })

    test('team_status within the active window is active', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('team_status', ACTIVE_WINDOW_MS - 1)],
      })
      expect(result.state).toBe('active')
      expect(result.reasonCode).toBe('recent_status_report')
    })

    test('team_report within the active window is active', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('team_report', ACTIVE_WINDOW_MS - 1)],
      })
      expect(result.state).toBe('active')
      expect(result.reasonCode).toBe('recent_status_report')
    })

    test('active window boundary: exactly at ACTIVE_WINDOW_MS is still active (inclusive)', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('pty_output', ACTIVE_WINDOW_MS)],
      })
      expect(result.state).toBe('active')
    })

    test('active window boundary: one ms past ACTIVE_WINDOW_MS falls through to waiting/quiet', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('pty_output', ACTIVE_WINDOW_MS + 1)],
      })
      expect(result.state).not.toBe('active')
    })

    test('stdin_write within the waiting window (past active window) is waiting', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('stdin_write', ACTIVE_WINDOW_MS + 1)],
      })
      expect(result.state).toBe('waiting')
      expect(result.reasonCode).toBe('recent_stdin_write')
    })

    test('run_started within the waiting window is waiting', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('run_started', WAITING_WINDOW_MS - 1)],
      })
      expect(result.state).toBe('waiting')
      expect(result.reasonCode).toBe('recent_run_start')
    })

    test('waiting window boundary: exactly at WAITING_WINDOW_MS is still waiting (inclusive)', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('stdin_write', WAITING_WINDOW_MS)],
      })
      expect(result.state).toBe('waiting')
    })

    test('waiting window boundary: one ms past WAITING_WINDOW_MS falls through to quiet', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('stdin_write', WAITING_WINDOW_MS + 1)],
      })
      expect(result.state).toBe('quiet')
      expect(result.reasonCode).toBe('quiet_since_last_activity')
    })

    test('a stale pty_output signal (past both active and waiting windows) within the quiet window is quiet', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('pty_output', WAITING_WINDOW_MS + 60_000)],
      })
      expect(result.state).toBe('quiet')
    })

    test('quiet window boundary: exactly at QUIET_WINDOW_MS is still quiet (inclusive)', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('pty_output', QUIET_WINDOW_MS)],
      })
      expect(result.state).toBe('quiet')
    })

    test('quiet window boundary: one ms past QUIET_WINDOW_MS is possibly_stalled', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('pty_output', QUIET_WINDOW_MS + 1)],
      })
      expect(result.state).toBe('possibly_stalled')
      expect(result.reasonCode).toBe('possibly_stalled_since_last_activity')
    })

    test('no signal at all with a pending task is conservatively quiet, not possibly_stalled', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [],
      })
      expect(result.state).toBe('quiet')
      expect(result.lastActivityAt).toBeNull()
    })

    test('picks the most recent signal across kinds for last_activity_at/kind', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('run_started', 500_000), signal('pty_output', 10_000)],
      })
      expect(result.lastActivityKind).toBe('pty_output')
      expect(result.lastActivityAt).toBe(NOW - 10_000)
      expect(result.state).toBe('active')
    })

    test('a fresh stdin_write does not upgrade to active even though it is the most recent signal', () => {
      // stdin_write only proves the server nudged the agent, not that the
      // agent itself produced output — must stay "waiting", never "active".
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('stdin_write', 0)],
      })
      expect(result.state).toBe('waiting')
    })

    test('a fresh stdin_write supersedes status from the previous task', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('team_status', 5_000), signal('stdin_write', 0)],
      })
      expect(result.state).toBe('waiting')
      expect(result.lastActivityKind).toBe('stdin_write')
      expect(result.reasonCode).toBe('recent_stdin_write')
    })

    test('new PTY output after stdin_write upgrades the task to active', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('stdin_write', 5_000), signal('pty_output', 0)],
      })
      expect(result.state).toBe('active')
      expect(result.lastActivityKind).toBe('pty_output')
      expect(result.reasonCode).toBe('recent_output')
    })

    test('a new run start supersedes persisted status from an older run', () => {
      const result = classifyAgentActivity({
        hasLiveRun: true,
        nowMs: NOW,
        pendingTaskCount: 1,
        signals: [signal('team_status', 5_000), signal('run_started', 0)],
      })
      expect(result.state).toBe('waiting')
      expect(result.lastActivityKind).toBe('run_started')
      expect(result.reasonCode).toBe('recent_run_start')
    })
  })
})
