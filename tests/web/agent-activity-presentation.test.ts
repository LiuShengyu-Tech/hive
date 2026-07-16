import { describe, expect, test } from 'vitest'

import {
  formatRelativeActivityTime,
  presentAgentActivity,
} from '../../web/src/console/agent-activity-presentation.js'

describe('formatRelativeActivityTime', () => {
  const NOW = 1_700_000_000_000
  const translate = (
    key: Parameters<typeof formatRelativeActivityTime>[0],
    values?: Record<string, string | number>
  ) => {
    const messages: Record<string, string> = {
      'console.activityRelative.justNow': 'just now',
      'console.activityRelative.secondsAgo': '{n}s ago',
      'console.activityRelative.minutesAgo': '{n}m ago',
      'console.activityRelative.hoursAgo': '{n}h ago',
      'console.activityRelative.daysAgo': '{n}d ago',
    }
    const template = messages[key as unknown as string] ?? String(key)
    return template.replace(/\{(\w+)\}/g, (match, name: string) => {
      const value = values?.[name]
      return value === undefined ? match : String(value)
    })
  }

  test('under 10s is "just now"', () => {
    expect(formatRelativeActivityTime(translate, NOW - 5_000, NOW)).toBe('just now')
  })

  test('under 60s is seconds', () => {
    expect(formatRelativeActivityTime(translate, NOW - 45_000, NOW)).toBe('45s ago')
  })

  test('under an hour is minutes', () => {
    expect(formatRelativeActivityTime(translate, NOW - 5 * 60_000, NOW)).toBe('5m ago')
  })

  test('under a day is hours', () => {
    expect(formatRelativeActivityTime(translate, NOW - 3 * 60 * 60_000, NOW)).toBe('3h ago')
  })

  test('a day or more is days', () => {
    expect(formatRelativeActivityTime(translate, NOW - 2 * 24 * 60 * 60_000, NOW)).toBe('2d ago')
  })
})

describe('presentAgentActivity', () => {
  const NOW = 1_700_000_000_000
  const translate = (
    key: Parameters<typeof presentAgentActivity>[0],
    values?: Record<string, string | number>
  ) => {
    const messages: Record<string, string> = {
      'console.activityState.active': 'active',
      'console.activityState.waiting': 'waiting',
      'console.activityState.quiet': 'quiet',
      'console.activityState.possiblyStalled': 'no recent activity',
      'console.activityState.offline': 'offline',
      'console.activityReason.ptyNotRunning': 'Agent is not running',
      'console.activityReason.noPendingTask': 'No pending task',
      'console.activityReason.recentOutput': 'Recently active',
      'console.activityReason.recentStatusReport': 'Recently reported status',
      'console.activityReason.recentStdinWrite': 'Just received a task',
      'console.activityReason.recentRunStart': 'Just started',
      'console.activityReason.quietSinceLastActivity': 'No recent activity',
      'console.activityReason.possiblyStalledSinceLastActivity': 'No activity for a while',
      'console.activityRelative.justNow': 'just now',
      'console.activityRelative.secondsAgo': '{n}s ago',
      'console.activityRelative.minutesAgo': '{n}m ago',
      'console.activityRelative.hoursAgo': '{n}h ago',
      'console.activityRelative.daysAgo': '{n}d ago',
    }
    const template = messages[key as unknown as string] ?? String(key)
    return template.replace(/\{(\w+)\}/g, (match, name: string) => {
      const value = values?.[name]
      return value === undefined ? match : String(value)
    })
  }

  test('waiting for "no pending task" never mentions being stuck/stalled', () => {
    const result = presentAgentActivity(
      translate,
      {
        activityReasonCode: 'no_pending_task',
        activityState: 'waiting',
        lastActivityAt: NOW - 600_000,
      },
      NOW
    )
    expect(result.label).toBe('waiting')
    expect(result.label.toLowerCase()).not.toContain('stall')
    expect(result.label.toLowerCase()).not.toContain('stuck')
    expect(result.tooltip).toBe('No pending task · 10m ago')
  })

  test('possibly_stalled uses conservative wording, not "stalled"/"stuck"', () => {
    const result = presentAgentActivity(
      translate,
      {
        activityReasonCode: 'possibly_stalled_since_last_activity',
        activityState: 'possibly_stalled',
        lastActivityAt: NOW - 15 * 60_000,
      },
      NOW
    )
    expect(result.label).toBe('no recent activity')
    expect(result.label.toLowerCase()).not.toContain('stall')
    expect(result.label.toLowerCase()).not.toContain('stuck')
    expect(result.tooltip).toBe('No activity for a while · 15m ago')
  })

  test('active includes the reason and relative time in the tooltip', () => {
    const result = presentAgentActivity(
      translate,
      { activityReasonCode: 'recent_output', activityState: 'active', lastActivityAt: NOW - 5_000 },
      NOW
    )
    expect(result.label).toBe('active')
    expect(result.tooltip).toBe('Recently active · just now')
  })

  test('missing activity fields fall back to a conservative offline presentation', () => {
    const result = presentAgentActivity(translate, {}, NOW)
    expect(result.label).toBe('offline')
    expect(result.tooltip).toBe('Agent is not running')
  })
})
