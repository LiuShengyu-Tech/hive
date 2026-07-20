// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { useChatActivity } from '../../web/src/console/useChatActivity.js'

const { listChatActivityMock } = vi.hoisted(() => ({
  listChatActivityMock: vi.fn(),
}))

vi.mock('../../web/src/api.js', async () => {
  const actual =
    await vi.importActual<typeof import('../../web/src/api.js')>('../../web/src/api.js')
  return {
    ...actual,
    listChatActivity: listChatActivityMock,
  }
})

class MockWebSocket {
  static instances: MockWebSocket[] = []

  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onopen: (() => void) | null = null
  readyState = 0

  constructor(readonly url: string) {
    MockWebSocket.instances.push(this)
  }

  close() {
    if (this.readyState === 3) return
    this.readyState = 3
    this.onclose?.()
  }

  triggerOpen() {
    this.readyState = 1
    this.onopen?.()
  }

  triggerMessage(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) })
  }

  triggerClose() {
    this.readyState = 3
    this.onclose?.()
  }
}

const flushPromises = async () => {
  await Promise.resolve()
  await Promise.resolve()
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  listChatActivityMock.mockReset()
  MockWebSocket.instances = []
})

const setup = () => {
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', MockWebSocket as never)
}

describe('useChatActivity', () => {
  test('initial load requests a bounded limit, then opens exactly one WS connection', async () => {
    setup()
    listChatActivityMock.mockResolvedValueOnce([])

    renderHook(() => useChatActivity('ws-1'))
    await act(async () => {
      await flushPromises()
    })

    expect(listChatActivityMock).toHaveBeenCalledWith('ws-1', { limit: 200 })
    expect(MockWebSocket.instances).toHaveLength(1)
    expect(MockWebSocket.instances[0]?.url).toBe('ws://localhost:3000/ws/activity/ws-1')
  })

  test('on open, polls once to catch up, then relies on push — no ongoing interval poll', async () => {
    setup()
    listChatActivityMock.mockResolvedValueOnce([]) // initial HTTP load
    renderHook(() => useChatActivity('ws-1'))
    await act(async () => {
      await flushPromises()
    })

    listChatActivityMock.mockResolvedValueOnce([]) // open -> catch-up poll
    await act(async () => {
      MockWebSocket.instances[0]?.triggerOpen()
      await flushPromises()
    })
    expect(listChatActivityMock).toHaveBeenCalledTimes(2)

    // With the socket healthy, no fallback interval should fire even after a
    // long idle period — the WS push is the only ongoing update path.
    await act(async () => {
      vi.advanceTimersByTime(30_000)
      await flushPromises()
    })
    expect(listChatActivityMock).toHaveBeenCalledTimes(2)
  })

  test('a WS push appends a new entry immediately, with no poll-interval delay', async () => {
    setup()
    listChatActivityMock.mockResolvedValueOnce([])
    const { result } = renderHook(() => useChatActivity('ws-1'))
    await act(async () => {
      await flushPromises()
    })
    listChatActivityMock.mockResolvedValueOnce([])
    await act(async () => {
      MockWebSocket.instances[0]?.triggerOpen()
      await flushPromises()
    })

    await act(async () => {
      MockWebSocket.instances[0]?.triggerMessage({
        entries: [
          {
            created_at: 5000,
            from_agent_id: null,
            id: 'msg:1',
            kind: 'user_input',
            text: 'hello',
            to_agent_id: 'ws-1:orchestrator',
          },
        ],
        type: 'activity-append',
      })
    })

    expect(result.current.entries).toHaveLength(1)
    expect(result.current.entries[0]).toMatchObject({ id: 'msg:1', text: 'hello' })
  })

  test('a stale/out-of-order WS update never regresses an already-applied dispatch state', async () => {
    setup()
    listChatActivityMock.mockResolvedValueOnce([])
    const { result } = renderHook(() => useChatActivity('ws-1'))
    await act(async () => {
      await flushPromises()
    })
    listChatActivityMock.mockResolvedValueOnce([])
    await act(async () => {
      MockWebSocket.instances[0]?.triggerOpen()
      await flushPromises()
    })

    await act(async () => {
      MockWebSocket.instances[0]?.triggerMessage({
        entries: [
          {
            created_at: 1000,
            from_agent_id: 'ws-1:orchestrator',
            id: 'dispatch:d1',
            kind: 'dispatch',
            state: 'reported',
            to_agent_id: 'worker-1',
            updated_at: 2000,
          },
        ],
        type: 'activity-append',
      })
    })
    expect(result.current.entries[0]).toMatchObject({ id: 'dispatch:d1', state: 'reported' })

    // A stale re-delivery (e.g. a reconnect catch-up racing the live push)
    // reports the same dispatch at an earlier state — must not regress it.
    await act(async () => {
      MockWebSocket.instances[0]?.triggerMessage({
        entries: [
          {
            created_at: 1000,
            from_agent_id: 'ws-1:orchestrator',
            id: 'dispatch:d1',
            kind: 'dispatch',
            state: 'submitted',
            to_agent_id: 'worker-1',
            updated_at: 1500,
          },
        ],
        type: 'activity-append',
      })
    })
    expect(result.current.entries).toHaveLength(1)
    expect(result.current.entries[0]).toMatchObject({ id: 'dispatch:d1', state: 'reported' })
  })

  test('merges a public progress update by id and keeps its newest label', async () => {
    setup()
    listChatActivityMock.mockResolvedValueOnce([])
    const { result } = renderHook(() => useChatActivity('ws-1'))
    await act(async () => {
      await flushPromises()
    })
    listChatActivityMock.mockResolvedValueOnce([])
    await act(async () => {
      MockWebSocket.instances[0]?.triggerOpen()
      await flushPromises()
    })

    await act(async () => {
      MockWebSocket.instances[0]?.triggerMessage({
        entries: [
          {
            created_at: 1000,
            from_agent_id: 'ws-1:orchestrator',
            id: 'progress:p1',
            kind: 'orchestrator_progress',
            label: 'Assigned implementation',
            updated_at: 1000,
          },
        ],
        type: 'activity-append',
      })
      MockWebSocket.instances[0]?.triggerMessage({
        entries: [
          {
            created_at: 1000,
            from_agent_id: 'ws-1:orchestrator',
            id: 'progress:p1',
            kind: 'orchestrator_progress',
            label: 'Implementation complete',
            updated_at: 2000,
          },
        ],
        type: 'activity-append',
      })
    })

    expect(result.current.entries).toHaveLength(1)
    expect(result.current.entries[0]).toMatchObject({
      id: 'progress:p1',
      label: 'Implementation complete',
    })
  })

  test('on close, falls back to polling and reconnects with backoff; polling stops once reconnected', async () => {
    setup()
    listChatActivityMock.mockResolvedValue([])
    renderHook(() => useChatActivity('ws-1'))
    await act(async () => {
      await flushPromises()
    })
    await act(async () => {
      MockWebSocket.instances[0]?.triggerOpen()
      await flushPromises()
    })
    const callsAfterOpen = listChatActivityMock.mock.calls.length

    await act(async () => {
      MockWebSocket.instances[0]?.triggerClose()
      await flushPromises()
    })

    // Fallback poll ticks while the socket is down.
    await act(async () => {
      vi.advanceTimersByTime(4000)
      await flushPromises()
    })
    expect(listChatActivityMock.mock.calls.length).toBeGreaterThan(callsAfterOpen)

    // Backoff reconnect opens a second socket.
    await act(async () => {
      vi.advanceTimersByTime(1000)
      await flushPromises()
    })
    expect(MockWebSocket.instances.length).toBeGreaterThanOrEqual(2)

    const pollsBeforeReconnectOpen = listChatActivityMock.mock.calls.length
    await act(async () => {
      MockWebSocket.instances[MockWebSocket.instances.length - 1]?.triggerOpen()
      await flushPromises()
    })
    // Reconnect's own catch-up poll is expected; the periodic fallback timer
    // must be cancelled from here on.
    const pollsRightAfterReconnect = listChatActivityMock.mock.calls.length
    expect(pollsRightAfterReconnect).toBeGreaterThan(pollsBeforeReconnectOpen)

    await act(async () => {
      vi.advanceTimersByTime(30_000)
      await flushPromises()
    })
    expect(listChatActivityMock.mock.calls.length).toBe(pollsRightAfterReconnect)
  })

  test('tears down the socket and timers when the workspace changes', async () => {
    setup()
    listChatActivityMock.mockResolvedValue([])
    const { rerender } = renderHook(({ workspaceId }) => useChatActivity(workspaceId), {
      initialProps: { workspaceId: 'ws-1' },
    })
    await act(async () => {
      await flushPromises()
    })
    await act(async () => {
      MockWebSocket.instances[0]?.triggerOpen()
      await flushPromises()
    })
    const firstSocket = MockWebSocket.instances[0]
    expect(firstSocket?.readyState).toBe(1)

    rerender({ workspaceId: 'ws-2' })
    expect(firstSocket?.readyState).toBe(3)
  })
})
