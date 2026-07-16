import { serializeChatActivityRecord } from './chat-activity-serializer.js'
import { getRequiredParam, readBoundedInt, route, sendJson } from './route-helpers.js'
import type { RouteDefinition } from './route-types.js'
import { requireUiTokenFromRequest } from './ui-auth-helpers.js'

const MAX_ACTIVITY_LIMIT = 200

export const chatActivityRoutes: RouteDefinition[] = [
  route(
    'GET',
    '/api/ui/workspaces/:workspaceId/activity',
    ({ params, request, response, store }) => {
      const workspaceId = getRequiredParam(
        response,
        params,
        'workspaceId',
        'Workspace id is required'
      )
      if (!workspaceId) {
        return
      }

      requireUiTokenFromRequest(request, store.validateUiToken)

      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      const limit = readBoundedInt(
        response,
        url.searchParams.get('limit'),
        'limit',
        MAX_ACTIVITY_LIMIT,
        MAX_ACTIVITY_LIMIT
      )
      if (limit === null) return

      const sinceParam = url.searchParams.get('since')
      let sinceMs: number | undefined
      if (sinceParam !== null) {
        if (!/^(0|[1-9][0-9]*)$/.test(sinceParam)) {
          sendJson(response, 400, { error: 'since must be a non-negative integer' })
          return
        }
        sinceMs = Number(sinceParam)
        if (!Number.isSafeInteger(sinceMs)) {
          sendJson(response, 400, { error: 'since must be a safe integer' })
          return
        }
      }

      const records = store.listChatActivity(workspaceId, {
        limit,
        ...(sinceMs !== undefined ? { sinceMs } : {}),
      })
      sendJson(response, 200, records.map(serializeChatActivityRecord))
    }
  ),
]
