import type { ChatActivityRecord } from './chat-activity-store.js'

/**
 * Wire shape per kind. `user_input`, `orchestrator_reply`, and
 * `orchestrator_reply_stream` are the only kinds allowed to carry `text`;
 * `orchestrator_progress` carries the same underlying value but under its
 * own `label` key (never `text`) — a short public coordination-progress
 * update, structurally distinct from a reply body. `agent_status` and
 * `dispatch` never include a text/body/label field at all, so a response
 * snapshot can assert the key is absent, not merely empty.
 */
export const serializeChatActivityRecord = (record: ChatActivityRecord) => {
  const base = {
    created_at: record.createdAt,
    from_agent_id: record.fromAgentId,
    id: record.id,
    kind: record.kind,
  }

  if (record.kind === 'user_input') {
    return {
      ...base,
      text: record.text ?? '',
      to_agent_id: record.toAgentId,
    }
  }

  if (record.kind === 'orchestrator_reply') {
    return {
      ...base,
      text: record.text ?? '',
    }
  }

  if (record.kind === 'orchestrator_reply_stream') {
    return {
      ...base,
      state: record.state,
      text: record.text ?? '',
      updated_at: record.updatedAt,
    }
  }

  if (record.kind === 'orchestrator_progress') {
    return {
      ...base,
      label: record.text ?? '',
    }
  }

  if (record.kind === 'agent_status') {
    return base
  }

  return {
    ...base,
    state: record.state,
    to_agent_id: record.toAgentId,
    updated_at: record.updatedAt,
  }
}
