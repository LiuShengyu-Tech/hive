// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'

import type { TeamListItem } from '../../src/shared/types.js'
import { AgentStatusList } from '../../web/src/console/AgentStatusList.js'
import { I18nProvider } from '../../web/src/i18n.js'

afterEach(() => cleanup())

const worker = (overrides: Partial<TeamListItem> = {}): TeamListItem => ({
  id: 'worker-1',
  name: 'Alice',
  pendingTaskCount: 0,
  role: 'coder',
  status: 'idle',
  ...overrides,
})

const renderList = (workers: TeamListItem[]) =>
  render(
    <I18nProvider>
      <AgentStatusList openTaskCount={2} workers={workers} />
    </I18nProvider>
  )

describe('AgentStatusList activity display', () => {
  test('renders both the task status pill and the activity pill for a worker', () => {
    renderList([
      worker({
        activityReasonCode: 'recent_output',
        activityState: 'active',
        lastActivityAt: Date.now(),
        status: 'working',
      }),
    ])

    const card = screen.getByTestId('console-agent-worker-1')
    expect(card).toHaveTextContent('Alice')
    expect(card).toHaveTextContent('working')
    expect(screen.getByTestId('console-agent-activity-worker-1')).toHaveTextContent('active')
  })

  test('a worker waiting on "no pending task" shows waiting, not stuck/stalled wording', () => {
    renderList([
      worker({
        activityReasonCode: 'no_pending_task',
        activityState: 'waiting',
        pendingTaskCount: 0,
        status: 'idle',
      }),
    ])

    const pill = screen.getByTestId('console-agent-activity-worker-1')
    expect(pill).toHaveTextContent('waiting')
    expect(pill.textContent?.toLowerCase()).not.toContain('stall')
    expect(pill.textContent?.toLowerCase()).not.toContain('stuck')
  })

  test('a possibly_stalled worker uses conservative wording, never "stalled"/"stuck"', () => {
    renderList([
      worker({
        activityReasonCode: 'possibly_stalled_since_last_activity',
        activityState: 'possibly_stalled',
        lastActivityAt: Date.now() - 15 * 60_000,
        pendingTaskCount: 1,
        status: 'working',
      }),
    ])

    const pill = screen.getByTestId('console-agent-activity-worker-1')
    expect(pill.textContent?.toLowerCase()).not.toContain('stall')
    expect(pill.textContent?.toLowerCase()).not.toContain('stuck')
  })

  test('a worker with no activity fields set falls back to the offline pill, not a crash', () => {
    renderList([worker()])
    expect(screen.getByTestId('console-agent-activity-worker-1')).toHaveTextContent('offline')
  })

  test('shows the empty state when there are no agents', () => {
    renderList([])
    expect(screen.getByText('No agents yet')).toBeInTheDocument()
  })

  test('shows the open task count', () => {
    renderList([])
    expect(screen.getByTestId('console-open-task-count')).toHaveTextContent('2')
  })
})
