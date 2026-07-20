// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TeamListItem, WorkspaceSummary } from '../../src/shared/types.js'
import type { ChatActivityEntry } from '../../web/src/api.js'
import { ConsolePane } from '../../web/src/console/ConsolePane.js'
import { I18nProvider } from '../../web/src/i18n.js'

const { listChatActivityMock, sendUserInputMock, getWorkspaceTasksMock } = vi.hoisted(() => ({
  listChatActivityMock: vi.fn(),
  sendUserInputMock: vi.fn(),
  // Mocked (not asserted-away by unavailability) so a regression that brings
  // back ConsolePane's own tasks poll fails loudly via the "never called"
  // assertion below, instead of silently hitting the real network layer.
  getWorkspaceTasksMock: vi.fn(),
}))

vi.mock('../../web/src/api.js', async () => {
  const actual =
    await vi.importActual<typeof import('../../web/src/api.js')>('../../web/src/api.js')
  return {
    ...actual,
    getWorkspaceTasks: getWorkspaceTasksMock,
    listChatActivity: listChatActivityMock,
    sendUserInput: sendUserInputMock,
  }
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const workspace: WorkspaceSummary = {
  id: 'ws-1',
  name: 'Alpha',
  path: '/tmp/alpha',
}

const workers: TeamListItem[] = [
  { id: 'worker-1', name: 'Alice', pendingTaskCount: 0, role: 'coder', status: 'working' },
]

const SECRET_DISPATCH_TEXT = 'internal-dispatch-instructions-should-not-render'

const renderConsole = (entries: ChatActivityEntry[], onOpenTerminal = vi.fn()) => {
  listChatActivityMock.mockResolvedValue(entries)
  sendUserInputMock.mockResolvedValue(undefined)
  return {
    onOpenTerminal,
    ...render(
      <I18nProvider>
        <ConsolePane onOpenTerminal={onOpenTerminal} workers={workers} workspace={workspace} />
      </I18nProvider>
    ),
  }
}

describe('ConsolePane', () => {
  test('renders a visible bubble for user_input and a redacted card for dispatch events', async () => {
    renderConsole([
      {
        kind: 'user_input',
        id: 'msg:1',
        createdAt: 1000,
        fromAgentId: null,
        text: 'Ship the login page by Friday',
        toAgentId: `${workspace.id}:orchestrator`,
      },
      {
        kind: 'dispatch',
        id: 'dispatch:d1',
        createdAt: 2000,
        fromAgentId: `${workspace.id}:orchestrator`,
        state: 'reported',
        toAgentId: 'worker-1',
        updatedAt: 2500,
      },
    ])

    expect(await screen.findByTestId('console-message-user')).toHaveTextContent(
      'Ship the login page by Friday'
    )
    const dispatchCard = await screen.findByTestId('console-event-dispatch')
    expect(dispatchCard).toHaveTextContent('Alice')
    expect(dispatchCard).toHaveTextContent('Orchestrator')
    // The dispatch card must never render the internal instruction text —
    // this component only ever receives redacted entries, but assert the
    // rendered DOM too so a future prop change can't reintroduce a leak.
    expect(screen.queryByText(SECRET_DISPATCH_TEXT)).toBeNull()
    expect(document.body.textContent).not.toContain(SECRET_DISPATCH_TEXT)
  })

  test('shows the empty state when there is no activity yet', async () => {
    renderConsole([])
    expect(await screen.findByTestId('console-feed-empty')).toBeInTheDocument()
  })

  test('sending a message calls sendUserInput and clears the composer', async () => {
    renderConsole([])
    const input = await screen.findByTestId('console-input')
    fireEvent.change(input, { target: { value: 'Hello orchestrator' } })
    fireEvent.click(screen.getByTestId('console-send'))

    await waitFor(() => {
      expect(sendUserInputMock).toHaveBeenCalledWith(workspace.id, 'Hello orchestrator')
    })
    await waitFor(() => {
      expect((input as HTMLTextAreaElement).value).toBe('')
    })
  })

  test('opens the Orchestrator terminal modal via the CMD button', async () => {
    const onOpenTerminal = vi.fn()
    renderConsole([], onOpenTerminal)

    fireEvent.click(await screen.findByTestId('console-open-terminal'))
    expect(onOpenTerminal).toHaveBeenCalledTimes(1)
  })

  test('no longer renders its own member/task sidebar or polls tasks — WorkersPane is the sole status area', async () => {
    renderConsole([])
    await screen.findByTestId('console-feed-empty')

    expect(screen.queryByTestId('console-agent-panel')).not.toBeInTheDocument()
    expect(screen.queryByTestId('console-open-task-count')).not.toBeInTheDocument()
    expect(getWorkspaceTasksMock).not.toHaveBeenCalled()
  })

  test('the composer textarea has an accessible label', async () => {
    renderConsole([])
    const input = await screen.findByTestId('console-input')
    expect(input).toHaveAccessibleName('Message the orchestrator…')
    expect(screen.getByLabelText('Message the orchestrator…')).toBe(input)
  })

  test('Enter (no shift) sends the message', async () => {
    renderConsole([])
    const input = await screen.findByTestId('console-input')
    fireEvent.change(input, { target: { value: 'Ship it' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => {
      expect(sendUserInputMock).toHaveBeenCalledWith(workspace.id, 'Ship it')
    })
  })

  test('Shift+Enter does not send', async () => {
    renderConsole([])
    const input = await screen.findByTestId('console-input')
    fireEvent.change(input, { target: { value: 'Line one' } })
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })

    // Give any (incorrect) async send a tick to fire before asserting absence.
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(sendUserInputMock).not.toHaveBeenCalled()
    expect((input as HTMLTextAreaElement).value).toBe('Line one')
  })

  test('disables the composer and shows a busy affordance while sending, then re-enables', async () => {
    let resolveSend!: () => void
    sendUserInputMock.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveSend = resolve
      })
    )
    listChatActivityMock.mockResolvedValue([])
    render(
      <I18nProvider>
        <ConsolePane onOpenTerminal={vi.fn()} workers={workers} workspace={workspace} />
      </I18nProvider>
    )

    const input = await screen.findByTestId('console-input')
    fireEvent.change(input, { target: { value: 'Long-running send' } })
    const sendButton = screen.getByTestId('console-send')
    fireEvent.click(sendButton)

    await waitFor(() => {
      expect(input).toBeDisabled()
      expect(input).toHaveAttribute('aria-busy', 'true')
      expect(sendButton).toBeDisabled()
      expect(sendButton).toHaveAttribute('aria-busy', 'true')
      expect(sendButton).toHaveTextContent('Sending…')
    })

    resolveSend()

    await waitFor(() => {
      expect(input).not.toBeDisabled()
      expect(input).toHaveAttribute('aria-busy', 'false')
      expect(sendButton).toHaveTextContent('Send')
    })
  })

  test('a failed send re-enables the composer, keeps the draft, and surfaces the error', async () => {
    renderConsole([])
    sendUserInputMock.mockRejectedValueOnce(new Error('network down'))
    const input = await screen.findByTestId('console-input')
    fireEvent.change(input, { target: { value: 'Retry me' } })
    fireEvent.click(screen.getByTestId('console-send'))

    expect(await screen.findByTestId('console-send-error')).toHaveTextContent('network down')
    expect(input).not.toBeDisabled()
    expect((input as HTMLTextAreaElement).value).toBe('Retry me')
  })
})
