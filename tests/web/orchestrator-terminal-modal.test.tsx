// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { OrchestratorPaneState } from '../../web/src/worker/OrchestratorPane.js'
import { OrchestratorTerminalModal } from '../../web/src/worker/OrchestratorTerminalModal.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const renderModal = (state: OrchestratorPaneState) => {
  const onClose = vi.fn()
  const onRemoveWorkspace = vi.fn()
  const onRestart = vi.fn()
  const onStart = vi.fn()
  render(
    <OrchestratorTerminalModal
      onClose={onClose}
      onRemoveWorkspace={onRemoveWorkspace}
      onRestart={onRestart}
      onStart={onStart}
      state={state}
    />
  )
  return { onClose, onRemoveWorkspace, onRestart, onStart }
}

describe('OrchestratorTerminalModal', () => {
  test('mounts the unique orch-pty portal target when running', () => {
    renderModal({ kind: 'running', runId: 'run-abc' })
    const slot = document.getElementById('orch-pty-run-abc')
    expect(slot).not.toBeNull()
    expect(slot?.getAttribute('data-pty-slot')).toBe('orchestrator')
    // Exactly one target for this runId — no duplicate portal mount points.
    expect(document.querySelectorAll('#orch-pty-run-abc')).toHaveLength(1)
  })

  test('renders the starting body while starting', () => {
    renderModal({ kind: 'starting' })
    expect(screen.getByTestId('orchestrator-starting-body')).toBeInTheDocument()
  })

  test('renders the stopped body and reuses onStart', () => {
    const { onStart } = renderModal({ kind: 'stopped' })
    expect(screen.getByTestId('orchestrator-stopped-body')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('orchestrator-start'))
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  test('renders the failed body and reuses onRestart / onRemoveWorkspace', () => {
    const { onRemoveWorkspace, onRestart } = renderModal({
      kind: 'failed',
      error: 'claude CLI not found in PATH',
    })
    expect(screen.getByTestId('orchestrator-failed-body')).toBeInTheDocument()
    expect(screen.getByTestId('orchestrator-error-message')).toHaveTextContent(
      'claude CLI not found in PATH'
    )
    fireEvent.click(screen.getByTestId('orchestrator-retry'))
    expect(onRestart).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByTestId('orchestrator-remove-workspace'))
    expect(onRemoveWorkspace).toHaveBeenCalledTimes(1)
  })

  test('close button dispatches onClose', () => {
    const { onClose } = renderModal({ kind: 'running', runId: 'run-abc' })
    fireEvent.click(screen.getByTestId('orchestrator-modal-close'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('escape inside the modal is reserved for the terminal instead of closing the dialog', () => {
    const { onClose } = renderModal({ kind: 'running', runId: 'run-abc' })

    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      code: 'Escape',
      key: 'Escape',
    })
    screen.getByTestId('orchestrator-modal').dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(onClose).not.toHaveBeenCalled()
  })

  test('has resize handles like WorkerModal', () => {
    renderModal({ kind: 'running', runId: 'run-abc' })
    expect(screen.getAllByRole('separator')).toHaveLength(2)
  })
})
