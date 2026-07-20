import { describe, expect, test } from 'vitest'

import {
  buildProtocolDoc,
  buildWorkerReminderTail,
  getHiveTeamRules,
  ORCHESTRATOR_REMINDER_TAIL,
} from '../../src/server/hive-team-guidance.js'

describe('ORCHESTRATOR_REMINDER_TAIL', () => {
  test('wraps the reminder in a hive-system-reminder XML envelope', () => {
    expect(ORCHESTRATOR_REMINDER_TAIL.startsWith('<hive-system-reminder>')).toBe(true)
    expect(ORCHESTRATOR_REMINDER_TAIL.endsWith('</hive-system-reminder>')).toBe(true)
  })

  test('names the role and the exact dispatch verb so a post-/compact agent can re-anchor', () => {
    expect(ORCHESTRATOR_REMINDER_TAIL).toContain('Hive Orchestrator')
    expect(ORCHESTRATOR_REMINDER_TAIL).toContain('team send "<worker-name>" "<task>"')
    expect(ORCHESTRATOR_REMINDER_TAIL).toContain('team cancel --dispatch <id> "<reason>"')
  })

  test('forbids the CLI built-in subagent escape hatch', () => {
    expect(ORCHESTRATOR_REMINDER_TAIL).toContain('Never call')
    expect(ORCHESTRATOR_REMINDER_TAIL).toContain('Task')
    expect(ORCHESTRATOR_REMINDER_TAIL).toContain('Explore')
  })

  test('prefers the segmented team reply --start/--append/--complete flow for formal answers', () => {
    expect(ORCHESTRATOR_REMINDER_TAIL).toContain('team reply --start')
    expect(ORCHESTRATOR_REMINDER_TAIL).toContain('team reply --append <reply-id>')
    expect(ORCHESTRATOR_REMINDER_TAIL).toContain('team reply --complete <reply-id>')
    expect(ORCHESTRATOR_REMINDER_TAIL).toContain('not internal dispatch/scheduling chatter')
    expect(ORCHESTRATOR_REMINDER_TAIL).toContain('arriving live')
  })

  test('keeps team reply --stdin as a one-shot fallback that never streams, once per answer', () => {
    expect(ORCHESTRATOR_REMINDER_TAIL).toContain('team reply --stdin')
    expect(ORCHESTRATOR_REMINDER_TAIL).toContain('never streams')
    expect(ORCHESTRATOR_REMINDER_TAIL).toContain('once per answer')
  })

  test('never claims per-token/character streaming or PTY parsing', () => {
    expect(ORCHESTRATOR_REMINDER_TAIL).not.toContain('token-by-token')
    expect(ORCHESTRATOR_REMINDER_TAIL).not.toContain('per-character')
    expect(ORCHESTRATOR_REMINDER_TAIL).not.toContain('PTY')
    expect(ORCHESTRATOR_REMINDER_TAIL).not.toContain('ANSI')
  })
})

describe('buildWorkerReminderTail', () => {
  test('wraps the reminder in a hive-system-reminder XML envelope', () => {
    const tail = buildWorkerReminderTail('disp-1234')
    expect(tail.startsWith('<hive-system-reminder>')).toBe(true)
    expect(tail.endsWith('</hive-system-reminder>')).toBe(true)
  })

  test('interpolates the dispatch_id into the team-report syntax line', () => {
    const tail = buildWorkerReminderTail('disp-abc')
    expect(tail).toContain('team report "<result>" --dispatch disp-abc')
    expect(tail).toContain('team report --stdin --dispatch disp-abc')
  })

  test('different dispatch_ids produce different reminder bodies', () => {
    const left = buildWorkerReminderTail('disp-1')
    const right = buildWorkerReminderTail('disp-2')
    expect(left).not.toEqual(right)
    expect(left).toContain('disp-1')
    expect(left).not.toContain('disp-2')
    expect(right).toContain('disp-2')
    expect(right).not.toContain('disp-1')
  })

  test('names the role and forbids nested subagents', () => {
    const tail = buildWorkerReminderTail('disp-x')
    expect(tail).toContain('Hive Worker')
    expect(tail).toContain('Do not launch nested CLI subagents')
  })
})

describe('buildProtocolDoc', () => {
  test('renders both orchestrator and worker rule sections', () => {
    const doc = buildProtocolDoc()
    expect(doc).toContain('## Orchestrator rules')
    expect(doc).toContain('## Worker rules')
    expect(doc).toContain('## `team` CLI — orchestrator')
    expect(doc).toContain('## `team` CLI — worker')
    expect(doc).toContain('team cancel --dispatch <id> "<reason>"')
    expect(doc).toContain('team reply --stdin')
    expect(doc).toContain('team reply --start')
    expect(doc).toContain('team reply --append <reply-id>')
    expect(doc).toContain('team reply --complete <reply-id>')
  })

  test('documents the public coordination-progress channel, separate from reply, without fabricating streaming', () => {
    const doc = buildProtocolDoc()
    expect(doc).toContain('team progress "<public-label>"')
    expect(doc).toContain('Analyzing the request')
    expect(doc).toContain('real state changes only')
  })

  test('mentions the .hive/PROTOCOL.md cat-recover path explicitly', () => {
    const doc = buildProtocolDoc()
    expect(doc).toContain('`cat .hive/PROTOCOL.md`')
  })

  test('starts with an H1 heading so a tail of the file is still self-identifying', () => {
    const doc = buildProtocolDoc()
    expect(doc.split('\n')[0]).toBe('# Hive Team Protocol')
  })

  test('renders rule entries as a bulleted list (one bullet per rule, not a single paragraph)', () => {
    const doc = buildProtocolDoc()
    // Both sections should yield at least 3 bullets each (current rule counts
    // are 7 / 6; locking in "at least 3" tolerates future rule edits while
    // still catching the regression where renderRules collapsed bullets).
    const orchSection = doc.split('## Orchestrator rules')[1]?.split('## Worker rules')[0] ?? ''
    const workerSection = doc.split('## Worker rules')[1] ?? ''
    expect(
      orchSection.split('\n').filter((line) => line.startsWith('- ')).length
    ).toBeGreaterThanOrEqual(3)
    expect(
      workerSection.split('\n').filter((line) => line.startsWith('- ')).length
    ).toBeGreaterThanOrEqual(3)
  })
})

describe('getHiveTeamRules', () => {
  test('orchestrator rules instruct publishing progress on real state changes, never fabricated', () => {
    const rules = getHiveTeamRules({ role: 'orchestrator' }).join('\n')
    expect(rules).toContain('team progress')
    expect(rules).toContain('不要按秒/按 token 高频调用')
    expect(rules).toContain('不能虚构未发生的阶段')
  })

  test('worker rules never mention team progress — publishing it is Orchestrator-only', () => {
    const rules = getHiveTeamRules({ role: 'coder' }).join('\n')
    expect(rules).not.toContain('team progress')
  })
})
