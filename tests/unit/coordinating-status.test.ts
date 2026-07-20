import { describe, expect, test } from 'vitest'

import type { ChatActivityDispatchState, ChatActivityEntry } from '../../web/src/api.js'
import { deriveCoordinatingStatus } from '../../web/src/console/coordinating-status.js'

const dispatch = (
  id: string,
  state: ChatActivityDispatchState,
  createdAt = 1000,
  updatedAt = createdAt
): ChatActivityEntry => ({
  kind: 'dispatch',
  id,
  createdAt,
  fromAgentId: 'ws-1:orchestrator',
  state,
  toAgentId: 'worker-1',
  updatedAt,
})

const userInput = (id: string, createdAt: number): ChatActivityEntry => ({
  kind: 'user_input',
  id,
  createdAt,
  fromAgentId: null,
  text: 'hello',
  toAgentId: 'ws-1:orchestrator',
})

const orchestratorReply = (id: string, createdAt: number): ChatActivityEntry => ({
  kind: 'orchestrator_reply',
  id,
  createdAt,
  fromAgentId: 'ws-1:orchestrator',
  text: 'done',
})

describe('deriveCoordinatingStatus', () => {
  test('no entries -> null', () => {
    expect(deriveCoordinatingStatus([])).toBeNull()
  })

  test('an open dispatch (queued) -> coordinating, even with a later reply', () => {
    expect(
      deriveCoordinatingStatus([dispatch('d1', 'queued', 1000), orchestratorReply('r1', 2000)])
    ).toBe('coordinating')
  })

  test('an open dispatch (submitted) -> coordinating', () => {
    expect(deriveCoordinatingStatus([dispatch('d1', 'submitted')])).toBe('coordinating')
  })

  test('only reported/cancelled dispatches -> not coordinating', () => {
    expect(
      deriveCoordinatingStatus([dispatch('d1', 'reported'), dispatch('d2', 'cancelled')])
    ).toBeNull()
  })

  test('latest exchange is a user message with no reply yet -> awaiting-reply', () => {
    expect(deriveCoordinatingStatus([orchestratorReply('r1', 1000), userInput('u1', 2000)])).toBe(
      'awaiting-reply'
    )
  })

  test('latest exchange is a reply -> null (nothing pending)', () => {
    expect(
      deriveCoordinatingStatus([userInput('u1', 1000), orchestratorReply('r1', 2000)])
    ).toBeNull()
  })

  test('a resolved dispatch plus an already-answered user message -> null', () => {
    expect(
      deriveCoordinatingStatus([
        userInput('u1', 1000),
        orchestratorReply('r1', 1500),
        dispatch('d1', 'reported', 1000, 2000),
      ])
    ).toBeNull()
  })

  test('agent_status entries do not affect the derivation either way', () => {
    expect(
      deriveCoordinatingStatus([
        { kind: 'agent_status', id: 's1', createdAt: 500, fromAgentId: 'worker-1' },
      ])
    ).toBeNull()
  })
})
