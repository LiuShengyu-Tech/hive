import type { AgentActivityReasonCode, AgentActivityState } from '../../../src/shared/types.js'
import type { TranslationKey } from '../i18n.js'

type Translate = (key: TranslationKey, values?: Record<string, string | number>) => string

export const activityPillTone: Record<AgentActivityState, string> = {
  active: 'pill--green',
  waiting: 'pill--neutral',
  quiet: 'pill--ghost',
  possibly_stalled: 'pill--orange',
  offline: 'pill--ghost',
}

const activityLabelKey: Record<AgentActivityState, TranslationKey> = {
  active: 'worker.activityState.active',
  waiting: 'worker.activityState.waiting',
  quiet: 'worker.activityState.quiet',
  possibly_stalled: 'worker.activityState.possiblyStalled',
  offline: 'worker.activityState.offline',
}

const activityReasonKey: Record<AgentActivityReasonCode, TranslationKey> = {
  pty_not_running: 'worker.activityReason.ptyNotRunning',
  no_pending_task: 'worker.activityReason.noPendingTask',
  recent_output: 'worker.activityReason.recentOutput',
  recent_status_report: 'worker.activityReason.recentStatusReport',
  recent_stdin_write: 'worker.activityReason.recentStdinWrite',
  recent_run_start: 'worker.activityReason.recentRunStart',
  quiet_since_last_activity: 'worker.activityReason.quietSinceLastActivity',
  possibly_stalled_since_last_activity: 'worker.activityReason.possiblyStalledSinceLastActivity',
}

/**
 * Relative time bucketed to whole seconds/minutes/hours/days — good enough
 * for a tooltip, doesn't need sub-second precision.
 */
export const formatRelativeActivityTime = (t: Translate, atMs: number, nowMs: number): string => {
  const diffMs = Math.max(0, nowMs - atMs)
  const diffSec = Math.floor(diffMs / 1000)
  if (diffSec < 10) return t('worker.activityRelative.justNow')
  if (diffSec < 60) return t('worker.activityRelative.secondsAgo', { n: diffSec })
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return t('worker.activityRelative.minutesAgo', { n: diffMin })
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return t('worker.activityRelative.hoursAgo', { n: diffHour })
  const diffDay = Math.floor(diffHour / 24)
  return t('worker.activityRelative.daysAgo', { n: diffDay })
}

export interface AgentActivityPresentation {
  label: string
  pillTone: string
  tooltip: string
}

export const presentAgentActivity = (
  t: Translate,
  worker: {
    activityReasonCode?: AgentActivityReasonCode
    activityState?: AgentActivityState
    lastActivityAt?: number | null
  },
  nowMs: number = Date.now()
): AgentActivityPresentation => {
  const state = worker.activityState ?? 'offline'
  const reasonCode = worker.activityReasonCode ?? 'pty_not_running'
  const reasonText = t(activityReasonKey[reasonCode])
  const tooltip =
    worker.lastActivityAt != null
      ? `${reasonText} · ${formatRelativeActivityTime(t, worker.lastActivityAt, nowMs)}`
      : reasonText

  return {
    label: t(activityLabelKey[state]),
    pillTone: activityPillTone[state],
    tooltip,
  }
}
