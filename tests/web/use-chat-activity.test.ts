// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { ChatActivityEntry } from '../../web/src/api.js'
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

const flushPromises = async () => {
  await Promise.resolve()
  await Promise.resolve()
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  listChatActivityMock.mockReset()
})

const dispatchEntry = (
  state: 'submitted' | 'reported',
  createdAt: number,
  updatedAt: number
): ChatActivityEntry => ({
  kind: 'dispatch',
  id: 'dispatch:d1',
  createdAt,
  fromAgentId: 'ws-1:orchestrator',
  state,
  toAgentId: 'worker-1',
  updatedAt,
})

describe('useChatActivity', () => {
  test('replaces a dispatch entry in place when a later poll reports a new state for the same id', async () => {
    vi.useFakeTimers()
    listChatActivityMock
      .mockResolvedValueOnce([dispatchEntry('submitted', 1000, 1000)])
      .mockResolvedValueOnce([dispatchEntry('reported', 1000, 2000)])

    const { result } = renderHook(() => useChatActivity('ws-1'))

    await act(async () => {
      await flushPromises()
    })
    expect(result.current.entries).toHaveLength(1)
    expect(result.current.entries[0]).toMatchObject({ id: 'dispatch:d1', state: 'submitted' })

    await act(async () => {
      vi.advanceTimersByTime(1500)
      await flushPromises()
    })

    // Same id, new state — must replace, not duplicate.
    expect(result.current.entries).toHaveLength(1)
    expect(result.current.entries[0]).toMatchObject({ id: 'dispatch:d1', state: 'reported' })

    // Cursor advances on the dispatch's updatedAt (2000), not its stale
    // createdAt (1000): the *third* poll must ask for events since >= 2000,
    // with the 1ms overlap applied.
    listChatActivityMock.mockResolvedValueOnce([])
    await act(async () => {
      vi.advanceTimersByTime(1500)
      await flushPromises()
    })
    expect(listChatActivityMock).toHaveBeenLastCalledWith('ws-1', { sinceMs: 1999 })
  })

  test('initial load requests a bounded limit, not a since cursor', async () => {
    vi.useFakeTimers()
    listChatActivityMock.mockResolvedValueOnce([])

    renderHook(() => useChatActivity('ws-1'))
    await act(async () => {
      await flushPromises()
    })

    expect(listChatActivityMock).toHaveBeenCalledWith('ws-1', { limit: 200 })
  })
})
