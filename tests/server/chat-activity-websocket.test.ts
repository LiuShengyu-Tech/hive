import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test } from 'vitest'
import WebSocket from 'ws'

import { startTestServer } from '../helpers/test-server.js'
import { getUiCookie } from '../helpers/ui-session.js'

const tempServers: Array<() => Promise<void>> = []
const tempDirs: string[] = []

const waitFor = async (
  assertion: () => void | Promise<void>,
  timeoutMs = 4000,
  intervalMs = 25
) => {
  const deadline = Date.now() + timeoutMs
  let lastError: unknown
  while (Date.now() <= deadline) {
    try {
      await assertion()
      return
    } catch (error) {
      lastError = error
      await new Promise((resolve) => setTimeout(resolve, intervalMs))
    }
  }
  throw lastError
}

const toWsUrl = (baseUrl: string, suffix: string) => baseUrl.replace('http://', 'ws://') + suffix

const openSocket = async (url: string, cookie: string) =>
  await new Promise<WebSocket>((resolve, reject) => {
    const socket = new WebSocket(url, { headers: { cookie } })
    socket.once('open', () => resolve(socket))
    socket.once('error', reject)
  })

// Unlike `openSocket`, resolves only once the *first* message has actually
// arrived — attaching a `message` listener after `open` has a real race
// against a server that sends synchronously from its upgrade callback.
const openSocketAndReadFirstMessage = async (url: string, cookie: string) =>
  await new Promise<{ message: string; socket: WebSocket }>((resolve, reject) => {
    const socket = new WebSocket(url, { headers: { cookie } })
    socket.once('message', (chunk) => resolve({ message: chunk.toString(), socket }))
    socket.once('error', reject)
  })

const expectUpgradeStatus = async (url: string, cookie: string, statusCode: number) => {
  await new Promise<void>((resolve, reject) => {
    const socket = new WebSocket(url, { headers: { cookie } })
    socket.once('unexpected-response', (_request, response) => {
      try {
        expect(response.statusCode).toBe(statusCode)
        response.resume()
        resolve()
      } catch (error) {
        reject(error)
      }
    })
    socket.once('open', () => reject(new Error('Expected websocket upgrade to fail')))
    socket.once('error', () => {})
  })
}

interface ActivityAppendMessage {
  entries: Array<Record<string, unknown>>
  type: 'activity-append'
}

const collectAppendedEntries = (socket: WebSocket) => {
  const entries: Array<Record<string, unknown>> = []
  socket.on('message', (chunk) => {
    const payload = JSON.parse(chunk.toString()) as ActivityAppendMessage | { type: string }
    if (payload.type === 'activity-append' && 'entries' in payload) {
      entries.push(...payload.entries)
    }
  })
  return entries
}

/** Real workspace + started (real PTY) orchestrator and worker, so tokens exist. */
const setupWorkspace = async () => {
  const server = await startTestServer()
  tempServers.push(server.close)
  const cookie = await getUiCookie(server.baseUrl)
  const workspacePath = mkdtempSync(join(tmpdir(), 'hive-chat-activity-ws-'))
  tempDirs.push(workspacePath)
  const passiveScript = join(workspacePath, 'passive.js')
  writeFileSync(passiveScript, "process.stdin.setEncoding('utf8'); process.stdin.resume();\n")

  const workspaceResponse = await fetch(`${server.baseUrl}/api/workspaces`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ autostart_orchestrator: false, name: 'Alpha', path: workspacePath }),
  })
  expect(workspaceResponse.status).toBe(201)
  const workspace = (await workspaceResponse.json()) as { id: string }
  const orchestratorId = `${workspace.id}:orchestrator`

  const workerResponse = await fetch(`${server.baseUrl}/api/workspaces/${workspace.id}/workers`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ name: 'Alice', role: 'coder' }),
  })
  const worker = (await workerResponse.json()) as { id: string }

  for (const agentId of [orchestratorId, worker.id]) {
    await fetch(`${server.baseUrl}/api/workspaces/${workspace.id}/agents/${agentId}/config`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        command: '/bin/bash',
        args: ['-lc', `"${process.execPath}" "${passiveScript}"`],
      }),
    })
    await fetch(`${server.baseUrl}/api/workspaces/${workspace.id}/agents/${agentId}/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ hive_port: String(new URL(server.baseUrl).port) }),
    })
  }

  return { cookie, orchestratorId, server, worker, workspace }
}

afterEach(async () => {
  for (const close of tempServers.splice(0)) await close()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { force: true, recursive: true })
})

describe('chat activity websocket', () => {
  test('rejects an upgrade with no UI cookie (401)', async () => {
    const server = await startTestServer()
    tempServers.push(server.close)
    await expectUpgradeStatus(toWsUrl(server.baseUrl, '/ws/activity/missing'), '', 401)
  })

  test('rejects an upgrade for a workspace that does not exist (404)', async () => {
    const server = await startTestServer()
    tempServers.push(server.close)
    const cookie = await getUiCookie(server.baseUrl)
    await expectUpgradeStatus(toWsUrl(server.baseUrl, '/ws/activity/does-not-exist'), cookie, 404)
  })

  test('sends an activity-ready message once connected', async () => {
    const { cookie, server, workspace } = await setupWorkspace()
    const { message, socket } = await openSocketAndReadFirstMessage(
      toWsUrl(server.baseUrl, `/ws/activity/${workspace.id}`),
      cookie
    )
    expect(JSON.parse(message)).toEqual({ type: 'activity-ready' })
    socket.close()
  })

  test('a real user_input push arrives over the socket with the same redaction as the HTTP endpoint', async () => {
    const { cookie, server, workspace } = await setupWorkspace()
    const socket = await openSocket(toWsUrl(server.baseUrl, `/ws/activity/${workspace.id}`), cookie)
    const entries = collectAppendedEntries(socket)

    const userInputResponse = await fetch(
      `${server.baseUrl}/api/workspaces/${workspace.id}/user-input`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ text: 'Ship it by Friday' }),
      }
    )
    expect(userInputResponse.status).toBe(202)

    await waitFor(() => {
      expect(entries).toContainEqual(
        expect.objectContaining({ kind: 'user_input', text: 'Ship it by Friday' })
      )
    })
    socket.close()
  })

  test('dispatch lifecycle and worker report push over the socket without leaking bodies', async () => {
    const { orchestratorId, server, workspace, worker } = await setupWorkspace()
    const cookie = await getUiCookie(server.baseUrl)
    const socket = await openSocket(toWsUrl(server.baseUrl, `/ws/activity/${workspace.id}`), cookie)
    const entries = collectAppendedEntries(socket)

    const SECRET_DISPATCH_TEXT = 'SECRET-do-not-leak-over-ws'
    const sendResponse = await fetch(`${server.baseUrl}/api/team/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        project_id: workspace.id,
        from_agent_id: orchestratorId,
        token: server.store.peekAgentToken(orchestratorId),
        to: 'Alice',
        text: SECRET_DISPATCH_TEXT,
      }),
    })
    expect(sendResponse.status).toBe(202)
    const sendBody = (await sendResponse.json()) as { dispatch_id: string }

    await waitFor(() => {
      expect(entries).toContainEqual(
        expect.objectContaining({ id: `dispatch:${sendBody.dispatch_id}`, kind: 'dispatch' })
      )
    })

    const SECRET_REPORT_TEXT = 'SECRET-REPORT-do-not-leak-over-ws'
    const reportResponse = await fetch(`${server.baseUrl}/api/team/report`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        project_id: workspace.id,
        from_agent_id: worker.id,
        token: server.store.peekAgentToken(worker.id),
        result: SECRET_REPORT_TEXT,
        dispatch_id: sendBody.dispatch_id,
        artifacts: ['secret/path.ts'],
      }),
    })
    expect(reportResponse.status).toBe(202)

    await waitFor(() => {
      expect(entries).toContainEqual(
        expect.objectContaining({ id: `dispatch:${sendBody.dispatch_id}`, state: 'reported' })
      )
    })

    const rawText = JSON.stringify(entries)
    expect(rawText).not.toContain(SECRET_DISPATCH_TEXT)
    expect(rawText).not.toContain(SECRET_REPORT_TEXT)
    expect(rawText).not.toContain('secret/path.ts')
    for (const entry of entries) {
      if (entry.kind === 'dispatch') {
        expect(Object.keys(entry)).not.toContain('text')
        expect(Object.keys(entry)).not.toContain('report_text')
        expect(Object.keys(entry)).not.toContain('artifacts')
      }
    }
    socket.close()
  })

  test('a segmented reply pushes start/append/complete as one evolving entry, in real time', async () => {
    const { orchestratorId, server, workspace } = await setupWorkspace()
    const cookie = await getUiCookie(server.baseUrl)
    const orchToken = server.store.peekAgentToken(orchestratorId)
    const socket = await openSocket(toWsUrl(server.baseUrl, `/ws/activity/${workspace.id}`), cookie)
    const entries = collectAppendedEntries(socket)

    const startResponse = await fetch(`${server.baseUrl}/api/team/reply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        project_id: workspace.id,
        from_agent_id: orchestratorId,
        token: orchToken,
        segment: 'start',
        text: 'Here is ',
      }),
    })
    expect(startResponse.status).toBe(202)
    const startBody = (await startResponse.json()) as { reply_id: string; status: string }
    expect(startBody.status).toBe('streaming')

    await waitFor(() => {
      expect(entries).toContainEqual(
        expect.objectContaining({
          id: `reply-stream:${startBody.reply_id}`,
          kind: 'orchestrator_reply_stream',
          state: 'streaming',
          text: 'Here is ',
        })
      )
    })

    await fetch(`${server.baseUrl}/api/team/reply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        project_id: workspace.id,
        from_agent_id: orchestratorId,
        token: orchToken,
        segment: 'append',
        reply_id: startBody.reply_id,
        text: 'the plan.',
      }),
    })

    await waitFor(() => {
      expect(entries).toContainEqual(
        expect.objectContaining({
          id: `reply-stream:${startBody.reply_id}`,
          state: 'streaming',
          text: 'Here is the plan.',
        })
      )
    })

    await fetch(`${server.baseUrl}/api/team/reply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        project_id: workspace.id,
        from_agent_id: orchestratorId,
        token: orchToken,
        segment: 'complete',
        reply_id: startBody.reply_id,
        text: '',
      }),
    })

    await waitFor(() => {
      expect(entries).toContainEqual(
        expect.objectContaining({
          id: `reply-stream:${startBody.reply_id}`,
          state: 'complete',
          text: 'Here is the plan.',
        })
      )
    })
    socket.close()
  })

  test('an orchestrator_progress push carries only id/from_agent_id/kind/created_at/label — no other fields', async () => {
    const { orchestratorId, server, workspace } = await setupWorkspace()
    const cookie = await getUiCookie(server.baseUrl)
    const orchToken = server.store.peekAgentToken(orchestratorId)
    const socket = await openSocket(toWsUrl(server.baseUrl, `/ws/activity/${workspace.id}`), cookie)
    const entries = collectAppendedEntries(socket)

    const response = await fetch(`${server.baseUrl}/api/team/progress`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        project_id: workspace.id,
        from_agent_id: orchestratorId,
        token: orchToken,
        label: 'Analyzing the request',
      }),
    })
    expect(response.status).toBe(202)

    await waitFor(() => {
      expect(entries).toContainEqual(
        expect.objectContaining({ kind: 'orchestrator_progress', label: 'Analyzing the request' })
      )
    })

    const pushed = entries.find((entry) => entry.kind === 'orchestrator_progress')
    expect(pushed).toBeDefined()
    expect(Object.keys(pushed ?? {}).sort()).toEqual(
      ['created_at', 'from_agent_id', 'id', 'kind', 'label'].sort()
    )
    // Never the internal-report/status field names, even absent — guards
    // against a future serializer change accidentally widening this shape.
    expect(Object.keys(pushed ?? {})).not.toContain('text')
    expect(Object.keys(pushed ?? {})).not.toContain('state')
    expect(Object.keys(pushed ?? {})).not.toContain('to_agent_id')
    socket.close()
  })

  test('a worker publishing progress is rejected and never pushed over the socket', async () => {
    const { server, workspace, worker } = await setupWorkspace()
    const cookie = await getUiCookie(server.baseUrl)
    const workerToken = server.store.peekAgentToken(worker.id)
    const socket = await openSocket(toWsUrl(server.baseUrl, `/ws/activity/${workspace.id}`), cookie)
    const entries = collectAppendedEntries(socket)

    const response = await fetch(`${server.baseUrl}/api/team/progress`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        project_id: workspace.id,
        from_agent_id: worker.id,
        token: workerToken,
        label: 'worker faking progress',
      }),
    })
    expect(response.status).toBe(403)

    // Give any (incorrect) async push a moment to arrive before asserting.
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(entries.filter((entry) => entry.kind === 'orchestrator_progress')).toEqual([])
    socket.close()
  })
})
