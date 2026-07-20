import type { IncomingMessage, Server } from 'node:http'

import type { WebSocket as WsSocket } from 'ws'
import { WebSocketServer } from 'ws'

import { serializeChatActivityRecord } from './chat-activity-serializer.js'
import { getLocalRequestRejection } from './local-request-guard.js'
import type { RuntimeStore } from './runtime-store.js'
import { readCookie } from './ui-auth-helpers.js'

const matchActivityPath = (pathname: string) => {
  const match = /^\/ws\/activity\/(?<workspaceId>[^/]+)$/.exec(pathname)
  const workspaceId = match?.groups?.workspaceId
  return workspaceId ? decodeURIComponent(workspaceId) : null
}

const rejectUpgrade = (
  socket: Parameters<Server['on']>[1] extends (...args: infer T) => void ? T[1] : never,
  status: string
) => {
  socket.write(`HTTP/1.1 ${status}\r\n\r\n`)
  socket.destroy()
}

export interface ChatActivityWebSocketServer {
  close: () => void
}

/**
 * Push channel for the redacted chat/activity feed. Every payload goes
 * through `serializeChatActivityRecord` — the exact same function
 * `GET /api/ui/workspaces/:id/activity` uses — so there is no second
 * redaction implementation that could drift and leak a dispatch/report/
 * status body. This socket never carries raw message or dispatch rows.
 */
export const createChatActivityWebSocketServer = (
  server: Server,
  store: RuntimeStore
): ChatActivityWebSocketServer => {
  const wss = new WebSocketServer({ noServer: true })
  const socketsByWorkspaceId = new Map<string, Set<WsSocket>>()

  const validateUpgradeSession = (request: IncomingMessage) => {
    const cookieHeader = Array.isArray(request.headers.cookie)
      ? request.headers.cookie.join('; ')
      : request.headers.cookie
    const token = readCookie(cookieHeader, 'akkoord_ui_token')
    return store.validateUiToken(token)
  }

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    const workspaceId = matchActivityPath(url.pathname)
    if (!workspaceId) return
    if (getLocalRequestRejection(request)) {
      rejectUpgrade(socket, '403 Forbidden')
      return
    }
    if (!validateUpgradeSession(request)) {
      rejectUpgrade(socket, '401 Unauthorized')
      return
    }
    try {
      store.getWorkspaceSnapshot(workspaceId)
    } catch {
      rejectUpgrade(socket, '404 Not Found')
      return
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      const sockets = socketsByWorkspaceId.get(workspaceId) ?? new Set<WsSocket>()
      sockets.add(ws)
      socketsByWorkspaceId.set(workspaceId, sockets)
      ws.on('close', () => {
        sockets.delete(ws)
        if (sockets.size === 0) {
          socketsByWorkspaceId.delete(workspaceId)
        }
      })
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ type: 'activity-ready' }))
      }
    })
  })

  const disposeListener = store.registerChatActivityListener((workspaceId, entries) => {
    const sockets = socketsByWorkspaceId.get(workspaceId)
    if (!sockets || sockets.size === 0) return
    const payload = JSON.stringify({
      entries: entries.map(serializeChatActivityRecord),
      type: 'activity-append',
    })
    for (const socket of sockets) {
      if (socket.readyState === socket.OPEN) {
        socket.send(payload)
      }
    }
  })

  return {
    close: () => {
      disposeListener()
      for (const sockets of socketsByWorkspaceId.values()) {
        for (const socket of sockets) socket.close()
      }
      socketsByWorkspaceId.clear()
      wss.close()
    },
  }
}
