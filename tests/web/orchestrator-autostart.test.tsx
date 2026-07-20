// @vitest-environment jsdom

import { cleanup, render } from '@testing-library/react'
import { StrictMode, useState } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { OrchestratorPaneState } from '../../web/src/worker/OrchestratorPane.js'
import { useOrchestratorAutostart } from '../../web/src/worker/useOrchestratorAutostart.js'

afterEach(() => {
  cleanup()
})

const Harness = ({
  onStart,
  state,
  workspaceId,
  strict = false,
}: {
  onStart: () => void
  state: OrchestratorPaneState
  workspaceId: string | undefined
  strict?: boolean
}) => {
  const body = <Body onStart={onStart} state={state} workspaceId={workspaceId} />
  return strict ? <StrictMode>{body}</StrictMode> : body
}

const Body = ({
  onStart,
  state,
  workspaceId,
}: {
  onStart: () => void
  state: OrchestratorPaneState
  workspaceId: string | undefined
}) => {
  useOrchestratorAutostart({ onStart, state, workspaceId })
  return null
}

describe('useOrchestratorAutostart', () => {
  test('calls onStart exactly once when a workspace enters in the stopped state', () => {
    const onStart = vi.fn()
    render(<Harness onStart={onStart} state={{ kind: 'stopped' }} workspaceId="ws-1" />)
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  test('does not call onStart for running/starting/failed states', () => {
    const onStart = vi.fn()
    const { rerender } = render(
      <Harness onStart={onStart} state={{ kind: 'running' }} workspaceId="ws-1" />
    )
    expect(onStart).not.toHaveBeenCalled()

    rerender(<Harness onStart={onStart} state={{ kind: 'starting' }} workspaceId="ws-1" />)
    expect(onStart).not.toHaveBeenCalled()

    rerender(
      <Harness onStart={onStart} state={{ kind: 'failed', message: 'boom' }} workspaceId="ws-1" />
    )
    expect(onStart).not.toHaveBeenCalled()
  })

  test('does not retry after the state transitions from starting to failed', () => {
    const onStart = vi.fn()
    const { rerender } = render(
      <Harness onStart={onStart} state={{ kind: 'stopped' }} workspaceId="ws-1" />
    )
    expect(onStart).toHaveBeenCalledTimes(1)

    rerender(<Harness onStart={onStart} state={{ kind: 'starting' }} workspaceId="ws-1" />)
    rerender(
      <Harness onStart={onStart} state={{ kind: 'failed', message: 'boom' }} workspaceId="ws-1" />
    )
    // A failed start must never trigger a retry loop back through 'stopped'.
    rerender(<Harness onStart={onStart} state={{ kind: 'stopped' }} workspaceId="ws-1" />)
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  test('respects a manual stop: does not re-fire once the run had reached running', () => {
    const onStart = vi.fn()
    const { rerender } = render(
      <Harness onStart={onStart} state={{ kind: 'stopped' }} workspaceId="ws-1" />
    )
    expect(onStart).toHaveBeenCalledTimes(1)

    rerender(<Harness onStart={onStart} state={{ kind: 'running' }} workspaceId="ws-1" />)
    // User manually stops it again — the workspace already had its one
    // auto-start attempt, so this must stay a no-op.
    rerender(<Harness onStart={onStart} state={{ kind: 'stopped' }} workspaceId="ws-1" />)
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  test('auto-starts again independently for a different workspace after switching', () => {
    const onStart = vi.fn()
    const { rerender } = render(
      <Harness onStart={onStart} state={{ kind: 'stopped' }} workspaceId="ws-1" />
    )
    expect(onStart).toHaveBeenCalledTimes(1)

    rerender(<Harness onStart={onStart} state={{ kind: 'stopped' }} workspaceId="ws-2" />)
    expect(onStart).toHaveBeenCalledTimes(2)

    // Switching back to ws-1 must not re-trigger — it already had its shot.
    rerender(<Harness onStart={onStart} state={{ kind: 'stopped' }} workspaceId="ws-1" />)
    expect(onStart).toHaveBeenCalledTimes(2)
  })

  test('does nothing while workspaceId is undefined (no workspace selected yet)', () => {
    const onStart = vi.fn()
    render(<Harness onStart={onStart} state={{ kind: 'stopped' }} workspaceId={undefined} />)
    expect(onStart).not.toHaveBeenCalled()
  })

  test('StrictMode double-invocation still only fires onStart once', () => {
    const onStart = vi.fn()
    render(<Harness onStart={onStart} state={{ kind: 'stopped' }} workspaceId="ws-1" strict />)
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  test('is stable under a component that re-renders repeatedly without a state change', () => {
    const onStart = vi.fn()
    const RerenderHarness = () => {
      const [, setTick] = useState(0)
      useOrchestratorAutostart({ onStart, state: { kind: 'stopped' }, workspaceId: 'ws-1' })
      return <button type="button" data-testid="tick" onClick={() => setTick((t) => t + 1)} />
    }
    const { getByTestId } = render(<RerenderHarness />)
    getByTestId('tick').click()
    getByTestId('tick').click()
    expect(onStart).toHaveBeenCalledTimes(1)
  })
})
