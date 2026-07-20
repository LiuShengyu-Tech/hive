// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TeamListItem } from '../../src/shared/types.js'
import { WorkerCard } from '../../web/src/worker/WorkerCard.js'

afterEach(() => {
  cleanup()
})

const worker = (overrides: Partial<TeamListItem> = {}): TeamListItem => ({
  id: 'worker-1',
  name: 'Alice',
  pendingTaskCount: 0,
  role: 'coder',
  status: 'working',
  ...overrides,
})

const renderCard = (overrides: Partial<TeamListItem> = {}) => {
  render(<WorkerCard hasRun onClick={vi.fn()} onAction={vi.fn()} worker={worker(overrides)} />)
  return screen.getByTestId('worker-card-activity-worker-1')
}

describe('WorkerCard activity pill — secondary, non-alarming member activity layer', () => {
  test('renders nothing when the item was never activity-enriched (e.g. demo fixtures, narrow test factories)', () => {
    render(<WorkerCard hasRun onClick={vi.fn()} onAction={vi.fn()} worker={worker()} />)
    expect(screen.queryByTestId('worker-card-activity-worker-1')).not.toBeInTheDocument()
    // The public status pill is unaffected either way.
    expect(screen.getByRole('status')).toHaveTextContent('running')
  })

  test('active: recent PTY output shows the active pill', () => {
    const pill = renderCard({
      activityReasonCode: 'recent_output',
      activityState: 'active',
      lastActivityAt: Date.now() - 5_000,
    })
    expect(pill).toHaveTextContent('active')
  })

  test('waiting: no pending task shows waiting, never implies the member is stuck', () => {
    const pill = renderCard({
      activityReasonCode: 'no_pending_task',
      activityState: 'waiting',
      pendingTaskCount: 0,
    })
    expect(pill).toHaveTextContent('waiting')
    expect(pill.textContent?.toLowerCase()).not.toContain('stall')
    expect(pill.textContent?.toLowerCase()).not.toContain('stuck')
  })

  test('quiet: 2-10 minutes since the last signal shows quiet', () => {
    const pill = renderCard({
      activityReasonCode: 'quiet_since_last_activity',
      activityState: 'quiet',
      lastActivityAt: Date.now() - 5 * 60_000,
    })
    expect(pill).toHaveTextContent('quiet')
  })

  test('possibly_stalled: uses conservative wording, never "stalled"/"stuck"/definitive claims', () => {
    const pill = renderCard({
      activityReasonCode: 'possibly_stalled_since_last_activity',
      activityState: 'possibly_stalled',
      lastActivityAt: Date.now() - 15 * 60_000,
    })
    expect(pill.textContent?.toLowerCase()).not.toContain('stall')
    expect(pill.textContent?.toLowerCase()).not.toContain('stuck')
    expect(pill.textContent?.toLowerCase()).not.toContain('dead')
  })

  test('offline: no live PTY shows offline regardless of public status', () => {
    const pill = renderCard({
      activityReasonCode: 'pty_not_running',
      activityState: 'offline',
    })
    expect(pill).toHaveTextContent('offline')
  })

  test('the activity pill is a secondary element distinct from the primary public status pill', () => {
    renderCard({
      activityReasonCode: 'recent_output',
      activityState: 'active',
      status: 'working',
    })
    const statusPill = screen.getByRole('status')
    const activityPill = screen.getByTestId('worker-card-activity-worker-1')
    expect(statusPill).not.toBe(activityPill)
    expect(statusPill).toHaveTextContent('running')
    expect(activityPill).toHaveTextContent('active')
  })
})
