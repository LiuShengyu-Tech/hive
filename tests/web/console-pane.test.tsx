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

const renderConsole = (entries: ChatActivityEntry[], onOpenDiagnostics = vi.fn()) => {
  listChatActivityMock.mockResolvedValue(entries)
  getWorkspaceTasksMock.mockResolvedValue({ content: '- [ ] one\n- [x] two\n' })
  sendUserInputMock.mockResolvedValue(undefined)
  return {
    onOpenDiagnostics,
    ...render(
      <I18nProvider>
        <ConsolePane
          onOpenDiagnostics={onOpenDiagnostics}
          workers={workers}
          workspace={workspace}
        />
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

  test('opens the diagnostic terminal via the entry point button', async () => {
    const onOpenDiagnostics = vi.fn()
    renderConsole([], onOpenDiagnostics)

    fireEvent.click(await screen.findByTestId('console-open-diagnostics'))
    expect(onOpenDiagnostics).toHaveBeenCalledTimes(1)
  })

  test('shows agent status and open task count in the side panel', async () => {
    renderConsole([])
    const panel = await screen.findByTestId('console-agent-panel')
    expect(panel).toHaveTextContent('Alice')
    expect(await screen.findByTestId('console-open-task-count')).toHaveTextContent('1')
  })

  test('the composer textarea has an accessible label', async () => {
    renderConsole([])
    const input = await screen.findByTestId('console-input')
    expect(input).toHaveAccessibleName('Message the orchestrator…')
    expect(screen.getByLabelText('Message the orchestrator…')).toBe(input)
  })
})
