import type { TeamListItem, WorkspaceSummary } from '../../../src/shared/types.js'

export const orchestratorAgentId = (workspaceId: string): string => `${workspaceId}:orchestrator`

/**
 * Resolves an agent id from a chat-activity entry to a display name.
 * `null` (or the user-input `from`) means the human user, not an agent.
 */
export const resolveAgentName = (
  agentId: string | null,
  workspace: WorkspaceSummary,
  workers: TeamListItem[],
  orchestratorLabel: string,
  userLabel: string
): string => {
  if (!agentId) return userLabel
  if (agentId === orchestratorAgentId(workspace.id)) return orchestratorLabel
  return workers.find((worker) => worker.id === agentId)?.name ?? agentId
}
