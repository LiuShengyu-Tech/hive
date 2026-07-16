import type { TeamListItem, TeamListItemPayload } from '../shared/types.js'

export const serializeTeamListItem = ({
  activityReasonCode,
  activityState,
  commandPresetId,
  id,
  lastActivityAt,
  lastActivityKind,
  lastPtyLine,
  name,
  pendingTaskCount,
  role,
  status,
}: TeamListItem): TeamListItemPayload => ({
  id,
  name,
  role,
  status,
  pending_task_count: pendingTaskCount,
  last_pty_line: lastPtyLine ?? null,
  command_preset_id: commandPresetId ?? null,
  // Callers that never ran the item through enrichTeamList (demo fixtures,
  // narrow unit-test factories) get a conservative default rather than an
  // undefined field on the wire.
  activity_state: activityState ?? 'offline',
  last_activity_at: lastActivityAt ?? null,
  last_activity_kind: lastActivityKind ?? null,
  activity_reason_code: activityReasonCode ?? 'pty_not_running',
})
