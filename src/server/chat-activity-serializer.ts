import type { ChatActivityRecord } from './chat-activity-store.js'

/**
 * Wire shape per kind. `user_input` is the only kind allowed to carry `text`;
 * `agent_status` and `dispatch` never include a text/body field at all, so a
 * response snapshot can assert the key is absent, not merely empty.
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
